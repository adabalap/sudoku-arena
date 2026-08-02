# Sudoku Arena PWA

A production-ready, installable Sudoku Progressive Web App with Google OAuth login,
an approved-user allowlist, solo and leader-led group play, real-time presence via
Socket.IO, and a gold/silver/bronze coin reward system. Built with React + Vite + TypeScript
+ MUI (Material Design 3 styling) on the frontend and Node.js + Express + TypeScript +
SQLite (via `better-sqlite3`) on the backend.

---

## 1. Project structure

```
sudoku-arena/
├── docker-compose.yml
├── .env.example
├── nginx/
│   ├── nginx.conf            (Docker Compose deployment)
│   └── nginx.baremetal.conf  (systemd + bare-metal deployment)
├── db/
│   ├── schema.sql      (reference copy — the backend applies its own embedded copy)
│   └── seed.sql        (reference copy — optional manual use)
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts
│       ├── config.ts
│       ├── db.ts           # SQLite connection + pg-syntax compatibility shim
│       ├── schema.ts        # embedded schema, applied automatically at startup
│       ├── types.ts
│       ├── auth/
│       │   ├── google.ts
│       │   └── middleware.ts
│       ├── routes/
│       │   ├── auth.ts
│       │   ├── users.ts
│       │   ├── games.ts
│       │   └── admin.ts
│       ├── sudoku/
│       │   ├── generator.ts
│       │   └── solver.ts
│       └── sockets/
│           ├── index.ts
│           ├── presence.ts
│           └── group.ts
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── vite.config.ts
    ├── tsconfig.json
    ├── index.html
    ├── public/
    │   ├── manifest.json
    │   ├── offline.html
    │   └── icons/
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── theme.ts
        ├── api/client.ts
        ├── context/AuthContext.tsx
        ├── context/SocketContext.tsx
        ├── sudoku/engine.ts
        ├── pwa/registerSW.ts
        ├── pwa/sw.ts
        ├── components/*.tsx
        └── pages/*.tsx
```

## 2. Database: SQLite (single file, no separate service)

Sudoku Arena stores everything in one SQLite file via `better-sqlite3` — a
single native npm dependency, no separate database container to run, patch,
back up, or open a port for. This app is allowlist-only for a known, small
set of users, so SQLite's per-connection write serialization (in WAL mode,
which allows concurrent readers alongside a writer) is not a bottleneck here.

The schema is applied automatically by the backend on startup (see
`backend/src/schema.ts` + `backend/src/db.ts`) — there's no migration step to
run by hand. `db/schema.sql` and `db/seed.sql` are kept as human-readable
reference copies of the same schema, for manual inspection with
`sqlite3 data/sudoku.db` if you ever want to poke around directly.

**Backups**: just copy the file — `cp data/sudoku.db backup-$(date +%F).db`
(or copy it out of the `sqlite-data` Docker volume). If you ever outgrow a
single file — many more concurrent group games than a handful of people
playing together — swapping `better-sqlite3` for `pg` behind the same
`pool.query()` shape in `db.ts` is a contained change.

## 3. Prerequisites on the OCI Ubuntu VM

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y docker.io docker-compose-plugin git ufw
sudo systemctl enable --now docker
sudo usermod -aG docker $USER   # log out/in after this

# Open firewall for HTTP/HTTPS (and SSH which should already be open)
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

Also open ports 80/443 in the OCI **Security List / Network Security Group** for the
VCN subnet — the Ubuntu firewall alone is not enough on OCI.

## 4. Google OAuth setup

1. Go to Google Cloud Console → APIs & Services → Credentials.
2. Create an OAuth 2.0 Client ID, type "Web application".
3. Authorized JavaScript origins: `https://sudoku.example.com`
4. Authorized redirect URIs: `https://sudoku.example.com/api/auth/google/callback`
5. Copy the Client ID and Client Secret into `.env` (see below).

## 5. Environment configuration

```bash
cp .env.example .env
nano .env
```

Fill in:
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- `SESSION_SECRET` (long random string, e.g. `openssl rand -hex 32`)
- `PUBLIC_URL=https://sudoku.example.com`
- `ALLOWLIST_EMAILS` — comma-separated emails allowed on first boot in addition to the DB table
- `SQLITE_PATH` — usually fine at the default; only change it if you want the file elsewhere

## 6. DNS and SSL

Point an A record for `sudoku.example.com` at your OCI VM's public IP. Then, on the VM:

```bash
sudo apt install -y certbot
sudo certbot certonly --standalone -d sudoku.example.com
```

Certificates land in `/etc/letsencrypt/live/sudoku.example.com/`. The provided
`nginx/nginx.conf` expects them mounted at that path (see `docker-compose.yml` volumes).
Set up renewal:

```bash
echo "0 3 * * * root certbot renew --quiet --deploy-hook 'docker compose -f /opt/sudoku-arena/docker-compose.yml restart nginx'" | sudo tee /etc/cron.d/certbot-renew
```

## 7. Deploy with Docker Compose (recommended)

```bash
git clone <your-repo-url> /opt/sudoku-arena
cd /opt/sudoku-arena
cp .env.example .env   # edit as above
docker compose build
docker compose up -d
# The SQLite schema is created automatically on backend startup, inside the
# `sqlite-data` named volume — nothing further to run.
docker compose logs -f
```

Visit `https://sudoku.example.com`.

To add the first admin without a UI, edit `ALLOWLIST_EMAILS` in `.env` and restart, or
run directly against the SQLite file inside the running container:

```bash
docker compose exec backend sh -c \
  "node -e \"require('/app/node_modules/better-sqlite3')('/app/data/sudoku.db').prepare(\
  \\\"INSERT OR IGNORE INTO allowlist (email, role) VALUES (?, 'admin')\\\").run('you@gmail.com')\""
```

## 8. Non-Docker fallback (bare metal on the VM)

```bash
# Backend
cd backend
npm ci
npm run build
mkdir -p data   # SQLite file + schema are created here automatically on first run
NODE_ENV=production node dist/index.js   # or use pm2 for process management

# Frontend (build static assets, serve via nginx)
cd ../frontend
npm ci
# Vite only reads .env files inside frontend/ — it never sees the root .env,
# even for a plain `npm run build`. Create this once:
cat > .env.local << 'EOF'
VITE_API_BASE_URL=/api
VITE_SOCKET_URL=/
VITE_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
EOF
npm run build   # outputs to frontend/dist
sudo cp -r dist/* /var/www/sudoku-arena/

# Nginx (system install instead of container)
sudo apt install -y nginx
sudo cp nginx/nginx.baremetal.conf /etc/nginx/sites-available/sudoku-arena
sudo ln -s /etc/nginx/sites-available/sudoku-arena /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Every time you rebuild the backend after a code update, restart whatever is
actually running it — rebuilding `dist/` alone does nothing until the running
process is restarted (`sudo systemctl restart sudoku-backend`, `pm2 restart
sudoku-backend`, or re-running `node dist/index.js` if you're running it bare).

Use `pm2` (`npm i -g pm2`) or a systemd unit to keep the backend alive across reboots:

```ini
# /etc/systemd/system/sudoku-backend.service
[Unit]
Description=Sudoku Arena backend
After=network.target

[Service]
WorkingDirectory=/opt/sudoku-arena/backend
ExecStart=/usr/bin/node dist/index.js
EnvironmentFile=/opt/sudoku-arena/.env
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

## 9. PWA icons

Drop your own `icon-192.png`, `icon-512.png`, and `icon-maskable-512.png` (512x512,
with ~20% safe-zone padding for maskable) into `frontend/public/icons/`. Placeholder
references are already wired into `manifest.json` and `index.html`.

## 10. First admin & approving users

- Fastest: add emails to `ALLOWLIST_EMAILS` in `.env` before first boot.
- Ongoing: sign in as an admin, use the **Admin area** in the burger menu (players list →
  approve/revoke), which calls the `admin` API routes in `backend/src/routes/admin.ts`.

## 11. What's included vs. what to extend

Included and functional: Google OAuth + allowlist auth, session cookies, full Sudoku
generator/solver with unique-solution puzzles at 3 difficulties, solo play with
save/resume, hints/notes/mistakes/timer, leader-led group play rooms with real-time
progress via Socket.IO, live user presence and status, gold/silver/bronze coin ledger
and rewards, leaderboard, admin approve/revoke API + screen, PWA manifest + service
worker + offline fallback + installability, Docker Compose deployment, Nginx TLS
reverse proxy config, DB schema + seed script.

Left as clearly-marked extension points (with comments in code): push notifications,
puzzle difficulty tuning beyond clue-count heuristics, invite-specific (vs. open) group
rooms, avatar image uploads (currently uses Google's `avatar_url` directly).

## 12. Troubleshooting

**"Missing required parameter: client_id" / Google "Error 400: invalid_request"**
This means the app built without `VITE_GOOGLE_CLIENT_ID` set — Vite bakes env
vars in at *build time*, so this bites people in two specific ways:
- Running `npm run dev` locally: Vite only reads env files inside `frontend/`
  (never the root `.env`). Copy `frontend/.env.example` to
  `frontend/.env.local` and fill in the same client ID as your root `.env`.
- Running via Docker: if you set `GOOGLE_CLIENT_ID` in the root `.env` *after*
  already building the image, a restart won't pick it up — you must rebuild:
  `docker compose build frontend && docker compose up -d`.

The login page now shows a clear on-screen warning instead of silently calling
Google with an empty client ID, so this should be obvious going forward.

**"Access blocked: this app's request is invalid" / origin mismatch**
Check that the exact origin you're testing from (`http://localhost:5173` for
local dev, `https://sudoku.example.com` for prod) is listed under Authorized
JavaScript origins for your OAuth Client ID in Google Cloud Console — it must
match exactly, including scheme and port.

**"Your Google account is not currently enabled for Sudoku Arena"**
Expected behavior for any account not in the `allowlist` table / not covered
by `ALLOWLIST_EMAILS`. Add the email via the Admin screen or `.env`.

**"Dynamic require of 'workbox-build' is not supported" during `npm run build`**
This means something upgraded `vite` past a version `vite-plugin-pwa` supports —
almost always caused by running `npm audit fix --force` in `frontend/`, which
force-installs breaking major-version bumps regardless of compatibility (npm
tells you this explicitly: "Will install vite@X, which is a breaking change").
Fix: restore the pinned versions and reinstall clean —
```bash
cd frontend
git checkout package.json    # or restore the versions from this README/repo
rm -rf node_modules package-lock.json
npm install
npm run build
```
The `vite`, `vite-plugin-pwa`, and `@vitejs/plugin-react` versions in
`frontend/package.json` are pinned exactly (no `^`) for this reason — they're
a tested-working combination, not just "latest that satisfies the range."
Don't run `npm audit fix --force` here without checking what it's about to
change first (`npm audit` alone is safe — it only reports).

Also avoid running builds as root (`sudo npm run build`): it can leave
root-owned files under `node_modules`/`dist` that a later non-root
`npm install` or deploy step can't overwrite, causing confusing permission
errors down the line. Fix ownership if this already happened:
`sudo chown -R $USER:$USER frontend/node_modules frontend/dist`.

