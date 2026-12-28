#!/bin/sh
set -eu
API_UPSTREAM="${API_UPSTREAM:-http://127.0.0.1:3030}"
API_UPSTREAM="${API_UPSTREAM%/}"
export API_UPSTREAM
exec /docker-entrypoint.sh nginx -g 'daemon off;'
