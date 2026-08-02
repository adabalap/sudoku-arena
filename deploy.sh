#!/usr/bin/env bash
#
# Sudoku Arena — bare-metal deploy (systemd + nginx, no Docker).
#
# Usage:  sudo -v && ./deploy.sh /tmp/sudoku-arena-9.zip
#
set -euo pipefail

ZIP_PATH="${1:-/tmp/sudoku-arena.zip}"
APP_DIR="/opt/sudoku-arena"
USER_GROUP="ubuntu:www-data"
BACKEND_SERVICE="sudoku-backend.service"
HEALTH_URL="http://127.0.0.1:4000/api/health"

# Where nginx serves the frontend from. Must match the `root` directive in your
# nginx site config. Leave empty if nginx points directly at
# $APP_DIR/frontend/dist (then no copy step is needed).
WEB_ROOT="/var/www/sudoku-arena"

# The SQLite database lives here and must SURVIVE deploys. Never delete it.
DATA_DIR="$APP_DIR/backend/data"

# Both projects compile TypeScript at deploy time, which lives in devDependencies.
# If NODE_ENV=production leaks into this shell, plain `npm ci` silently SKIPS dev
# dependencies and the build then fails with a confusing "tsc: not found".
# Unset it here; the systemd unit sets it for the running service regardless.
unset NODE_ENV

echo "==> 0. Pre-flight checks"
[ -f "$ZIP_PATH" ] || { echo "Error: archive $ZIP_PATH not found"; exit 1; }
command -v node >/dev/null || { echo "Error: node is not installed"; exit 1; }
command -v npm  >/dev/null || { echo "Error: npm is not installed"; exit 1; }
echo "    node $(node -v), npm $(npm -v)"

echo "==> 1. Backing up the database (deploys must never risk player data)"
if [ -f "$DATA_DIR/sudoku.db" ]; then
    BACKUP="$DATA_DIR/sudoku.db.bak-$(date +%Y%m%d-%H%M%S)"
    sudo cp "$DATA_DIR/sudoku.db" "$BACKUP"
    echo "    backed up -> $BACKUP"
else
    echo "    no existing database yet (first deploy) — skipping"
fi

echo "==> 2. Unpacking release"
# NOTE: -o overwrites files present in the archive. The archive deliberately
# contains no data/ dir and no .env.local, so the database and your local
# frontend env file are left untouched.
sudo unzip -q -o "$ZIP_PATH" -d /opt
sudo chown -R "$USER_GROUP" "$APP_DIR"

echo "==> 3. Frontend: install, build, publish"
cd "$APP_DIR/frontend"
[ -f .env.local ] || {
    echo "    ERROR: $APP_DIR/frontend/.env.local is missing."
    echo "    Vite reads env vars ONLY from files inside frontend/ at BUILD time."
    echo "    Without VITE_GOOGLE_CLIENT_ID the app builds fine but Google Sign-In"
    echo "    will be dead on arrival. Create it, then re-run this script:"
    echo ""
    echo "      cat > $APP_DIR/frontend/.env.local <<'EOF'"
    echo "      VITE_API_BASE_URL=/api"
    echo "      VITE_SOCKET_URL=/"
    echo "      VITE_GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com"
    echo "      EOF"
    exit 1
}
npm ci --include=dev
npm run build

if [ -n "$WEB_ROOT" ]; then
    echo "    publishing to $WEB_ROOT"
    sudo mkdir -p "$WEB_ROOT"
    sudo rsync -a --delete "$APP_DIR/frontend/dist/" "$WEB_ROOT/"
    sudo chown -R "$USER_GROUP" "$WEB_ROOT"
fi

echo "==> 4. Backend: install and COMPILE"
cd "$APP_DIR/backend"
npm ci --include=dev
# This step is essential: the archive ships TypeScript source only, so without
# it dist/index.js won't exist and the service will fail to start.
npm run build
[ -f dist/index.js ] || { echo "Error: backend build produced no dist/index.js"; exit 1; }

echo "==> 5. Database directory permissions"
# SQLite needs write access to the FILE *and* its DIRECTORY (for -wal/-shm
# sidecar files). Group-write matters if the service runs as www-data.
sudo mkdir -p "$DATA_DIR"
sudo chown -R "$USER_GROUP" "$DATA_DIR"
sudo chmod -R g+rwX "$DATA_DIR"

echo "==> 6. Restarting services"
sudo systemctl restart "$BACKEND_SERVICE"
# reload, not restart: applies config without dropping live connections.
sudo systemctl reload nginx.service

echo "==> 7. Verifying the backend is actually SERVING (not just started)"
# systemctl is-active only proves the process launched — it can still be
# crash-looping or failing to bind. Poll the health endpoint instead.
for i in $(seq 1 15); do
    if curl -fsS "$HEALTH_URL" > /tmp/sudoku-health.json 2>/dev/null; then
        echo "    health: $(cat /tmp/sudoku-health.json)"
        break
    fi
    if [ "$i" -eq 15 ]; then
        echo "Error: backend never became healthy. Recent logs:"
        sudo journalctl -u "$BACKEND_SERVICE" -n 40 --no-pager
        exit 1
    fi
    sleep 1
done

sudo systemctl is-active --quiet nginx.service || { echo "Error: nginx is not active"; exit 1; }

echo ""
echo "==> Deployment successful."
echo "    Backend version: $(grep -o '\"version\":\"[^\"]*\"' /tmp/sudoku-health.json || echo 'n/a')"
echo ""
echo "    On your phone/browser, confirm the frontend actually updated:"
echo "      open the burger menu and check the 'Build ...' line at the bottom."
echo "    If it shows an older build, the service worker is still serving a"
echo "    cached copy — accept the in-app refresh prompt, or hard-reload once."
