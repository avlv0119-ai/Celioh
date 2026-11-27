#!/usr/bin/env bash
# Sirve Celioh. en tu computadora tal como queda publicado:
#   http://localhost:8080/        → app (app/www)
#   http://localhost:8080/admin/  → Hub
#   http://localhost:8090/api/    → API (necesita api/config.php y MySQL)
# Uso: bash scripts/servir-local.sh
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
SITIO="$RAIZ/.sitio-local"
rm -rf "$SITIO" && mkdir -p "$SITIO"
for f in "$RAIZ"/app/www/* "$RAIZ"/app/www/.[!.]*; do [ -e "$f" ] && ln -s "$f" "$SITIO/"; done
ln -s "$RAIZ/admin" "$SITIO/admin"
echo "API:  http://localhost:8090/api/hora.php"
echo "App:  http://localhost:8080/?empresa=demo"
echo "Hub:  http://localhost:8080/admin/"
php -S 0.0.0.0:8090 -t "$RAIZ" >/dev/null 2>&1 &
API_PID=$!
trap 'kill $API_PID 2>/dev/null' EXIT
php -S 0.0.0.0:8080 -t "$SITIO"
