#!/bin/sh
set -eu
cd "$(dirname "$0")"
compiler=${CC:-clang}
if [ -z "${CC:-}" ] && [ -x /opt/homebrew/opt/llvm@22/bin/clang ]; then
  compiler=/opt/homebrew/opt/llvm@22/bin/clang
fi
if [ -z "${WASM_LD:-}" ]; then
  if command -v wasm-ld >/dev/null 2>&1; then
    WASM_LD=$(command -v wasm-ld)
  elif command -v rustc >/dev/null 2>&1; then
    triple=$(rustc -vV | sed -n 's/^host: //p')
    WASM_LD="$(rustc --print sysroot)/lib/rustlib/$triple/bin/gcc-ld/wasm-ld"
  fi
fi
if [ ! -x "${WASM_LD:-}" ]; then
  echo "Set WASM_LD to the path of wasm-ld." >&2
  exit 1
fi
tmp=$(mktemp -d)
trap 'rm -f "$tmp/selector.o" "$tmp/selector.wasm"; rmdir "$tmp"' EXIT
"$compiler" -std=c11 -Wall -Wextra -Werror -Oz --target=wasm32-unknown-unknown -ffreestanding -fno-builtin -nostdlib -c selector.c -o "$tmp/selector.o"
"$WASM_LD" --no-entry --export-memory --export=input --export=on_event --initial-memory=196608 --max-memory=196608 -z stack-size=32768 --strip-all "$tmp/selector.o" -o "$tmp/selector.wasm"
cp "$tmp/selector.wasm" selector.wasm
