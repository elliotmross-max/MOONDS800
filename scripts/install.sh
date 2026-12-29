#!/usr/bin/env bash
# Copies the package built by scripts/build.sh to a Move and unpacks it.
set -euo pipefail
cd "$(dirname "$0")/.."
DEVICE="${DEVICE:-ableton@move.local}"
MODULES="/data/UserData/schwung/modules/sound_generators"
TARBALL="build/moonds800-module.tar.gz"
[ -f "$TARBALL" ] || { echo "run bash scripts/build.sh first" >&2; exit 1; }
scp "$TARBALL" "$DEVICE:/data/UserData/"
ssh "$DEVICE" "mkdir -p '$MODULES' \
  && tar -xzf /data/UserData/moonds800-module.tar.gz -C '$MODULES' \
  && rm /data/UserData/moonds800-module.tar.gz"
echo "done. Reboot the Move and pick MOON DS800."
