(module
  (memory (export "memory") 1 1)
  (func (export "input") (result i32) i32.const 4096)
  (data (i32.const 0) "{\"note\":\"有一份超过或达到 30 元的支持，记得答谢\",\"highlight\":\"谢谢你的支持！\"}")
  (func (export "on_event") (param $kind i32) (param $length i32) (param $cents i32) (result i64)
    local.get $cents
    i32.const 3000
    i32.ge_s
    if (result i64)
      i64.const 102
    else
      i64.const 0
    end))
