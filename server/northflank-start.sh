#!/bin/sh
set -eu
# Refuse to start an empty disposable ledger when a volume is missing.
if ! grep -qs ' /data ' /proc/self/mountinfo; then
  echo 'Mount a persistent volume at /data before starting TnB.' >&2
  exit 1
fi
if [ "$(id -u)" = 0 ]; then
  install -d -m 0700 -o node -g node /data/tnb
  exec setpriv --reuid=node --regid=node --init-groups node src/index.js
fi
mkdir -p /data/tnb
exec node src/index.js
