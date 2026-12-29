//! Offline comparison of public SDK rehearsal calls. No application code,
//! filesystem access, network access or host functions are linked to guests.
use serde_json::{json, Value};
use std::{
    error::Error,
    io::{self, Read},
};
use wasmi::{Config, Engine, Linker, Memory, Module, Store, TypedFunc};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const LIMIT: u64 = 250_000;

fn describe(err: Box<dyn Error>) -> String {
    if err
        .downcast_ref::<wasmi::Error>()
        .and_then(|e| e.as_trap_code())
        == Some(wasmi::TrapCode::OutOfFuel)
    {
        return "已耗尽执行预算，请减少循环或重复解析".to_owned();
    }
    err.to_string()
}

struct Guest {
    store: Store<()>,
    memory: Memory,
    input: usize,
    call: TypedFunc<(i32, i32, i32), i64>,
    startup: u64,
}

impl Guest {
    fn new(code: &[u8]) -> Result<Self> {
        // Separate engines also measure first-call translation costs.
        let mut cfg = Config::default();
        cfg.consume_fuel(true);
        let engine = Engine::new(&cfg);
        let module = Module::new(&engine, code)?;
        let mut store = Store::new(&engine, ());
        store.set_fuel(LIMIT)?;
        let linker = Linker::new(&engine);
        let instance = linker.instantiate_and_start(&mut store, &module)?;
        let memory = instance
            .get_memory(&store, "memory")
            .ok_or("memory 未导出")?;
        let input = instance
            .get_typed_func::<(), i32>(&store, "input")?
            .call(&mut store, ())? as u32 as usize;
        let call = instance.get_typed_func::<(i32, i32, i32), i64>(&store, "on_event")?;
        let startup = LIMIT - store.get_fuel()?;
        Ok(Self {
            store,
            memory,
            input,
            call,
            startup,
        })
    }

    fn measure(&mut self, event: &Value) -> Result<(u64, bool)> {
        let bytes = event["body"].as_str().ok_or("缺少输入")?.as_bytes();
        if bytes.len() > 49152 {
            return Err("输入超出 48 KiB".into());
        }
        let kind = i32::try_from(event["kind"].as_i64().ok_or("缺少事件类型")?)?;
        let cents = i32::try_from(event["cents"].as_i64().ok_or("缺少金额")?)?;
        self.store.set_fuel(LIMIT)?;
        self.memory.write(&mut self.store, self.input, bytes)?;
        let result = self
            .call
            .call(&mut self.store, (kind, bytes.len() as i32, cents))? as u64;
        let consumed = LIMIT - self.store.get_fuel()?;
        let same = if result == 0 {
            event["expected"].is_null()
        } else {
            let offset = (result >> 32) as usize;
            let size = result as u32 as usize;
            if size == 0 || size > 16384 {
                return Err("模块返回长度无效".into());
            }
            let end = offset.checked_add(size).ok_or("输出地址溢出")?;
            let raw = self
                .memory
                .data(&self.store)
                .get(offset..end)
                .ok_or("输出越界")?;
            event["expected"]
                .as_str()
                .is_some_and(|text| text.as_bytes() == raw)
        };
        Ok((consumed, same))
    }
}

fn run() -> Result<()> {
    // The SDK writes a length-prefixed module followed by UTF-8 JSON. Nothing
    // in the payload is used as a filename or printed in the final report.
    let mut stream = io::stdin().lock();
    let mut size = [0; 4];
    stream.read_exact(&mut size)?;
    let size = u32::from_le_bytes(size) as usize;
    if !(8..=524288).contains(&size) {
        return Err("请检查模块长度".into());
    }
    let mut code = vec![0; size];
    stream.read_exact(&mut code)?;
    let events: Vec<Value> = serde_json::from_reader(stream.take(12 * 1024 * 1024))?;
    if !(1..=50).contains(&events.len()) {
        return Err("需要 1 至 50 次调用".into());
    }
    let mut session =
        Guest::new(&code).map_err(|e| format!("初始化失败，上限 {LIMIT} · {}", describe(e)))?;
    let mut startup = session.startup;
    let mut rows = Vec::new();
    let mut generation=0;
    for event in &events {
        let next=event["generation"].as_u64().unwrap_or(0);
        if generation!=next {session=Guest::new(&code)?; generation=next;}
        let index = event["index"].as_u64().ok_or("缺少事件序号")?;
        let mut first = Guest::new(&code)?;
        startup = startup.max(first.startup);
        let (cold, cold_matches) = first.measure(event).map_err(|e| {
            format!(
                "第 {index} 条 · 新实例执行失败，上限 {LIMIT} · {}",
                describe(e)
            )
        })?;
        let (sequence, same) = session.measure(event).map_err(|e| {
            format!(
                "第 {index} 条 · 连续执行失败，上限 {LIMIT} · {}",
                describe(e)
            )
        })?;
        if !same {
            return Err(
                format!("第 {index} 条 · wasmi 与 SDK 连续执行输出不同，请检查模块确定性").into(),
            );
        }
        rows.push(
            json!({"index":index,"cold":cold,"sequence":sequence,"sameAfterRestart":cold_matches}),
        );
    }
    println!("{}", json!({"limit":LIMIT,"startup":startup,"calls":rows}));
    Ok(())
}

fn main() {
    if let Err(err) = run() {
        eprintln!("解释器检查未通过 · {err}");
        std::process::exit(1);
    }
}
