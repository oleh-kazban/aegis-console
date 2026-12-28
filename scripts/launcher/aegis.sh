#!/bin/sh
# Starts Aegis, or runs the command given as arguments, with the Node.js in this package. Data is in ../manager-data unless DSM_DATA_DIR is set.
# shortcut: a symlink to this script is not resolved; resolve it when something needs one.
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd) || exit 1
for file in bin/node app/server/main.js app/web/index.html; do
  if [ ! -f "$ROOT/$file" ]; then
    printf 'Aegis package is incomplete: %s missing. Unpack or build the package again.\n' "$file" >&2
    exit 1
  fi
done
export NODE_ENV=production AEGIS_PACKAGE=1
export DSM_DATA_DIR="${DSM_DATA_DIR:-$ROOT/manager-data}"
exec "$ROOT/bin/node" "$ROOT/app/server/main.js" "$@"
