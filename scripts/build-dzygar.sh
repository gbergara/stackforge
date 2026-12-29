#!/bin/sh
# [#321] Build what runs on the Dzygar kernel (github.com/gbergara/dzygar): game (all the rules, being ported) or
# workforce (the large-company model). Leaves the .wasm and the kernel's own loader in dzygar/<name>/target/web/.
# Usage: sh scripts/build-dzygar.sh [game|workforce]
# To try an unreleased kernel: DZYGAR=/path/to/dzygar sh scripts/build-dzygar.sh
set -eu
name=${1:-game}
cd "$(dirname -- "$0")/../dzygar/$name"
export CARGO_TARGET_DIR="$PWD/target"
from=$PWD
if [ -n "${DZYGAR:-}" ]; then
  # Same source, with the pinned release swapped for the local folder.
  from=$CARGO_TARGET_DIR/local
  rm -rf "$from" && mkdir -p "$from" && cp -R src "$from/"
  sed "s#^\(dzygar-[a-z]*\) = .*#\1 = { path = \"$DZYGAR/crates/\1\" }#" Cargo.toml >"$from/Cargo.toml"
fi
# simd128: Chrome 91, Firefox 89, Safari 16.4 and later
export RUSTFLAGS="-C target-feature=+simd128"
cargo build --release --target wasm32-unknown-unknown --manifest-path "$from/Cargo.toml"
loader=$(cargo metadata --format-version 1 --manifest-path "$from/Cargo.toml" |
  node -e 'const m=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(m.packages.find((p)=>p.name==="dzygar-wasm").manifest_path.replace(/Cargo\.toml$/,"js/dzygar.mjs"))')
mkdir -p target/web
cp "$loader" target/web/
cp "target/wasm32-unknown-unknown/release/stackforge_$name.wasm" target/web/
wc -c "target/web/stackforge_$name.wasm"
