#!/bin/sh
# Starts the server in a container. A new volume belongs to root, but the server does not need to be root:
# it hands over the data folder and goes on as the user "node".
set -e
data="${RAILWAY_VOLUME_MOUNT_PATH:-${DATA_DIR:-/data}}"
server="node --disable-warning=ExperimentalWarning apps/server/dist/index.js"
if [ "$(id -u)" != 0 ]; then exec $server; fi

mkdir -p "$data"
[ "$(stat -c %U "$data")" = node ] || chown -R node:node "$data"
export HOME=/home/node
exec setpriv --reuid=node --regid=node --init-groups $server
