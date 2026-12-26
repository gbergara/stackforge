#!/bin/sh
# [#321] Build the optional Rust/WASM workforce kernel. Run only for the Rust challenger experiment.
# Usage: sh scripts/build-rust-workforce.sh
# Optional: RUSTC=/path/to/rustc sh scripts/build-rust-workforce.sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
RUSTC=${RUSTC:-rustc}
"$RUSTC" \
  --edition=2021 \
  --target wasm32-unknown-unknown \
  -C opt-level=3 \
  -C panic=abort \
  -C lto=fat \
  -C codegen-units=1 \
  -C debuginfo=0 \
  --crate-type=cdylib \
  "$ROOT/src/engine/rust/workforce_kernel.rs" \
  -o "$ROOT/src/engine/rust/workforce_kernel.wasm"
wc -c "$ROOT/src/engine/rust/workforce_kernel.wasm"
