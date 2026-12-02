#!/bin/sh
# Bind-mounted folders are often created by Docker as root. Hand the two
# Sonatelle folders to the unprivileged "node" user, then run as that user.
set -e
if [ "$(id -u)" = "0" ]; then
  for d in "${SONATELLE_DATA_DIR:-/data}" "${BACKUP_DIR:-}"; do
    [ -n "$d" ] || continue
    mkdir -p "$d"
    chown node:node "$d"
  done
  # The node user's own home, so tools that write there (Chromium for PDFs) can.
  export HOME=/home/node
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
