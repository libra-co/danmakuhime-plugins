// Optional measurement tool for this plugin. No desktop application required.
// Measure cold starts independently and exercise the full eight-item queue.
use serde_json::{json, Value};
use std::{env, fs};
use wasmi::{Config, Engine, Linker, Module, Store};
const BUDGET: u64 = 250_000;

fn check(
    code: &[u8],
    data: &Value,
    kind: &str,
    text: &str,
    prefix: &str,
    index: usize,
) -> (u64, u64) {
    let mut cfg = Config::default();
    cfg.consume_fuel(true);
    let engine = Engine::new(&cfg);
    let module = Module::new(&engine, code).unwrap();
    let mut store = Store::new(&engine, ());
    store.set_fuel(BUDGET).unwrap();
    let linker = Linker::new(&engine);
    let instance = linker.instantiate_and_start(&mut store, &module).unwrap();
    let ptr = instance
        .get_typed_func::<(), i32>(&store, "input")
        .unwrap()
        .call(&mut store, ())
        .unwrap() as usize;
    let run = instance
        .get_typed_func::<(i32, i32, i32), i64>(&store, "on_event")
        .unwrap();
    let mem = instance.get_memory(&store, "memory").unwrap();
    let tag = "a".repeat(32);
    let mut event = json!({"kind":kind,"time":1700000000, "room":tag,"session":tag,"event_id":tag,
      "viewer":format!("{:032}",7), "content":text,"cents":0,"count":1,"recovered":false});
    if kind == "source_chat" {
        event["platform"] = json!("twitch");
        event["source"] = json!(tag);
    }
    if text == "manual" {
        event["input"] = json!("🍵".repeat(256));
    }
    let frame = json!({"data":data,"event":event,"settings":{"prefix":prefix}});
    let b = serde_json::to_vec(&frame).unwrap();
    let mut fuel = [0; 2];
    for used in &mut fuel {
        store.set_fuel(BUDGET).unwrap();
        mem.write(&mut store, ptr, &b).unwrap();
        let ans = run
            .call(&mut store, (0, b.len() as i32, 0))
            .unwrap_or_else(|e| panic!("scenario {index}: {e}")) as u64;
        *used = BUDGET - store.get_fuel().unwrap();
        if (kind == "button" && text != "manual") || text.starts_with(prefix) {
            assert_ne!(ans, 0, "expected a matching rule in scenario {index}");
            let start = (ans >> 32) as usize;
            let end = start + (ans as u32 as usize);
            let reply: Value = serde_json::from_slice(&mem.data(&store)[start..end]).unwrap();
            assert_eq!(reply["rules"].as_array().unwrap().len(), 1);
        }
    }
    (fuel[0], fuel[1])
}
fn main() {
    let code = fs::read(env::args().nth(1).unwrap_or_else(|| "selector.wasm".into())).unwrap();
    let mut cold = 0;
    let mut warm = 0;
    let mut n = 0;
    for body in ["💬", "\"", "\\", "观", "a", "\u{1}"] {
        for prefix in ["提问".to_owned(), "🍊".repeat(80)] {
            let mut data = json!({"scope":"a".repeat(32),"paused":false,"state":format!("已满，可改题 · 8/8 · 口令「{prefix}」"),"latest":"已收题，同一人可原位改题"});
            for i in 0..8 {
                data[format!("u{i}")] = json!(format!("{i:032}"));
                data[format!("q{i}")] = json!(body.repeat(80));
            }
            let count = 510 - prefix.chars().count();
            let mut events = vec![
                ("chat", "无关内容".to_string()),
                ("chat", "　".repeat(512)),
                ("chat", " ".repeat(512)),
                ("button", "later".into()),
                ("button", "done".into()),
                ("button", "pause".into()),
                ("button", "manual".into()),
                ("stop", "".into()),
            ];
            for chr in ["🧪", "\"", "\\", "字", "\u{2}"] {
                events.push(("source_chat", format!("{prefix} X{}", chr.repeat(count))));
            }
            for (kind, text) in events {
                n += 1;
                let (c, w) = check(&code, &data, kind, &text, &prefix, n);
                cold = cold.max(c);
                warm = warm.max(w);
            }
        }
    }
    println!("{n} scenarios, cold max {cold}, warm max {warm}, limit {BUDGET}");
}
