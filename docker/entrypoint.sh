#!/bin/sh
set -eu
API_UPSTREAM="${API_UPSTREAM:-http://127.0.0.1:45321}"
API_UPSTREAM="${API_UPSTREAM%/}"
PWA_LISTEN="${PWA_LISTEN:-8080}"
export API_UPSTREAM
export PWA_LISTEN
exec /docker-entrypoint.sh nginx -g 'daemon off;'
