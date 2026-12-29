#!/bin/sh
# Build from a clean directory. Set WASM_CC and WASM_LD if they are not on PATH.
set -eu
cd "$(dirname "$0")"
out=${1:-selector.wasm}
test ! -e "$out" || { echo "使用新的输出文件名，目标已存在 $out" >&2; exit 2; }
cc=${WASM_CC:-clang}
ld=${WASM_LD:-wasm-ld}
tmp=$(mktemp -d)
trap 'rm -f "$tmp/queue.o" "$tmp/queue.wasm"; rmdir "$tmp"' EXIT
"$cc" --target=wasm32 -mbulk-memory -Oz -ffreestanding -nostdlib -fno-builtin \
    -std=c11 -Wall -Wextra -Werror -c selector.c -o "$tmp/queue.o"
"$ld" --no-entry --strip-all --export-memory --max-memory=262144 \
    --initial-memory=262144 "$tmp/queue.o" -o "$tmp/queue.wasm"
(set -C; cat "$tmp/queue.wasm" > "$out")
