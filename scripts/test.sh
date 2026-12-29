#!/usr/bin/env bash
# Builds the engine tests with the host compiler and runs them. No device,
# no Schwung checkout and no Docker needed.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
${CC:-cc} -std=gnu11 -O2 -Wall -Wextra -I src -I vendor/schwung -o build/test_engine \
    tests/test_engine.c src/moons800.c src/ds800_lfo.c src/ds800_sh.c src/ds800_mod.c -lm
./build/test_engine
