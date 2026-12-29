#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export COPYFILE_DISABLE=1   # keep macOS "._" files out of the package
IMAGE="${DSM_BUILD_IMAGE:-dsm-builder}"
CROSS="${CROSS_PREFIX:-aarch64-linux-gnu-}"
VERSION="$(python3 -c 'import json;print(json.load(open("module.json"))["version"])')"
[ -f vendor/schwung/plugin_api_v1.h ] || { echo "vendor header missing -- run scripts/vendor-header.sh update" >&2; exit 1; }
docker build -t "$IMAGE" -f scripts/Dockerfile .
docker run --rm -v "$PWD":/w -w /w "$IMAGE" bash -lc '
  set -euo pipefail
  mkdir -p build/pack
  '"$CROSS"'gcc -O2 -Wall -Wextra -fPIC -shared -I vendor/schwung \
      -o build/pack/dsp.so src/schwung_moons800.c src/moons800.c src/ds800_lfo.c src/ds800_sh.c src/ds800_mod.c -lm
  '"$CROSS"'strip --strip-unneeded build/pack/dsp.so
  cp module.json build/pack/
'
echo "built build/pack/"; ls -la build/pack/

# Stage under a top-level module directory so the manager's catalog install
# (extract into modules/sound_generators/) produces modules/sound_generators/moonds800/.
rm -rf dist/moonds800
mkdir -p dist/moonds800
cp build/pack/* dist/moonds800/
[ -f src/help.json ] && cp src/help.json dist/moonds800/help.json
[ -f LICENSE ] && cp LICENSE dist/moonds800/LICENSE
# Remote UI set -- the panel the host serves over the bridge.
cp web_ui.html remote-ui.css remote-ui.js remote-ui-schema.json dist/moonds800/
(cd dist && tar -czvf moonds800-module.tar.gz moonds800/)

TARBALL="build/moonds800-module.tar.gz"
mv dist/moonds800-module.tar.gz "$TARBALL"
echo "packaged $TARBALL (v$VERSION)"
tar -tzf "$TARBALL"
