#!/usr/bin/env bash
# Starts the whole demo: API, demo drivers and website. Ctrl+C stops all of it.
set -euo pipefail
cd "$(dirname "$0")"
WEB_PORT="${WEB_PORT:-5180}"
PY="$PWD/django-backend/venv/bin/python"
TOKEN_FILE=monitoring/prometheus/metrics_token
[ -s "$TOKEN_FILE" ] || python3 -c 'import secrets; print(secrets.token_urlsafe(32), end="")' > "$TOKEN_FILE"
export METRICS_TOKEN="$(cat "$TOKEN_FILE")"
export MQTT_BROKER="${MQTT_BROKER:-localhost}" DEMO_MODE=true

if [ ! -x "$PY" ]; then
  python3 -m venv django-backend/venv
  "$PY" -m pip install -q -r django-backend/requirements.txt
fi
[ -d frontend/node_modules/leaflet ] || (cd frontend && npm install)

if ! (exec 3<>/dev/tcp/localhost/1883) 2>/dev/null; then
  echo "Note: no MQTT broker on port 1883. The app still works, updating every few seconds."
  echo "      For instant updates: docker compose up -d mosquitto"
fi

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
(cd django-backend && "$PY" manage.py migrate --noinput -v 0 && "$PY" manage.py seed_demo)
(cd django-backend && exec "$PY" manage.py runserver 0.0.0.0:8000) &
(cd django-backend && exec "$PY" manage.py simulate_drivers) &
(cd frontend && exec node node_modules/vite/bin/vite.js --host 0.0.0.0 --port "$WEB_PORT" --strictPort) &
echo "TwendeGo: http://localhost:$WEB_PORT"
wait
