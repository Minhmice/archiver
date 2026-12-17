# Local development and recovery

## Prerequisites

Use Node.js 22.12+ and npm. From repository root:

```sh
npm ci
```

Do not commit credentials, `.env` files, SQLite files, WAL files, media, backup archives, or restic repository secrets. Keep secrets in the local environment, a password manager, or the host secret store.

## Services and ports

- API: `http://127.0.0.1:8787`
- Web/Vite: `http://127.0.0.1:5173`
- Realtime WebSocket: `ws://127.0.0.1:8788`

Start both API and web from repository root:

```sh
npm run dev
```

For separate terminals or service-focused debugging, use `npm run dev:server` and `npm run dev:web` independently.

API health:

```sh
curl http://127.0.0.1:8787/health
```

Realtime binds `127.0.0.1` by default. The HTTP entrypoint passes a port but no hostname to the listener; do not assume the localhost URL in the startup log restricts network access. Keep the API and realtime ports behind the host firewall and an authenticated HTTPS/WSS ingress. Vite is for local development, not a production ingress.

## Environment

Example browser-facing values for local development:

```sh
PUBLIC_ORIGIN=http://localhost:5173
REALTIME_PUBLIC_URL=ws://127.0.0.1:8788
```

`PUBLIC_ORIGIN` controls allowed browser origins. `REALTIME_PUBLIC_URL` is the browser-facing WebSocket URL when deployment is behind a proxy/tunnel. Keep credentials, password hashes, session tokens, Cloudflare tokens, and restic passwords out of source control and Git history.

## First-run bootstrap

Bootstrap runs locally, not through a public endpoint:

```sh
npx tsx ops/bootstrap.ts data/archiver.sqlite "Local Lead" lead@example.invalid '<local-password>'
```

The HTTP bootstrap route also checks that the request hostname is localhost and exists only for local first-run compatibility. Never proxy, port-forward, or expose that route to the Internet. Do not put the password in shell history in shared environments; use a local wrapper that reads it from a protected prompt or secret store.

If a lead loses access, [`ops/recover-admin.ts`](../../ops/recover-admin.ts) takes the database path, existing lead email and `ARCHIVER_NEW_PASSWORD` from a protected local environment. Confirm the database path and take a backup first; never put real credentials in the command examples or Git.

## SQLite and media backup

SQLite is canonical for metadata, permissions, placements, audit, commands, and media references. Media files are separate content-addressed files. SQLite backup alone is not a media backup.

Create a consistent SQLite snapshot plus a referenced-media manifest and SHA-256 checksums:

```sh
npx tsx ops/backup.ts backup data/archiver.sqlite data/media backups/archiver-$(date +%Y%m%d-%H%M%S)
```

The backup command uses native `better-sqlite3` backup, refuses an existing destination, records `manifest.json`, copies every path referenced by `media_objects` and `asset_variants`, and verifies each copied file. Missing, non-regular, escaping, or changed files fail the backup. It does not copy upload staging files under `.uploads` or browser/extension outboxes. Stop accepting new uploads and resolve pending or failed server upload jobs before snapshotting if you rely on a restorable ingest state. Unreferenced media is not silently included; clean it separately only after retention review.

Restore only into new, empty paths:

```sh
npx tsx ops/backup.ts restore backups/archiver-YYYYMMDD-HHMMSS /srv/archiver-restored/archiver.sqlite /srv/archiver-restored/media
```

Restore refuses overwrite, verifies database and media checksums, runs SQLite `integrity_check`, compares manifest paths to database references, and writes `<db>.restore-manifest.json`. Start the restored service with its own `DATABASE_PATH` and `MEDIA_DIR` only after verification. Never restore over a live database or media directory.

### Encrypted offsite media workflow (restic)

Use restic for encrypted offsite storage. Do not call an unencrypted copy, filesystem archive, or base64 encoding encryption. Store `RESTIC_REPOSITORY` and `RESTIC_PASSWORD_FILE` outside Git with restrictive permissions (for example, `chmod 600`). Keep the repository password and its recovery copy separate from the laptop.

Example setup and backup of the complete backup directory (SQLite snapshot, manifest, and media):

```sh
export RESTIC_REPOSITORY='s3:s3.amazonaws.com/example-archiver-backups'
export RESTIC_PASSWORD_FILE="$HOME/.config/archiver/restic-password"
chmod 600 "$RESTIC_PASSWORD_FILE"
restic init
restic backup backups/archiver-YYYYMMDD-HHMMSS --tag archiver
restic snapshots --tag archiver
restic check
```

Test encrypted recovery to a new directory before relying on it:

```sh
restic restore latest --tag archiver --target /srv/archiver-offsite-restore
npx tsx ops/backup.ts restore /srv/archiver-offsite-restore/backups/archiver-YYYYMMDD-HHMMSS /srv/archiver-offsite-restore/db.sqlite /srv/archiver-offsite-restore/media
```

For a media-only offsite copy, point restic at `data/media` and tag it separately; retain the matching SQLite backup and manifest so references remain auditable. Keep both obligations in the backup schedule. `restic forget --keep-daily ... --prune` is destructive; choose retention only after recovery testing.

## systemd sample

[`apps/server/src/index.ts`](../../apps/server/src/index.ts) starts HTTP, realtime and worker loops in one process. Run that entrypoint as one unprivileged service. Keep data and secrets outside the checkout. The HTTP port must be restricted by the deployment network/firewall. Serve the built `apps/web/dist` separately and route `/api` and `/health` to the HTTP API on the web origin; route the browser-facing WebSocket URL to the realtime port.

`/etc/systemd/system/archiver-api.service`:

```ini
[Unit]
After=network.target

[Service]
User=archiver
Group=archiver
WorkingDirectory=/srv/archiver
Environment=NODE_ENV=production
Environment=DATABASE_PATH=/srv/archiver-data/archiver.sqlite
Environment=MEDIA_DIR=/srv/archiver-data/media
Environment=PORT=8787
Environment=REALTIME_PORT=8788
Environment=REALTIME_ADDRESS=127.0.0.1
Environment=PUBLIC_ORIGIN=https://vault.example.com
Environment=REALTIME_PUBLIC_URL=wss://realtime.vault.example.com
EnvironmentFile=-/etc/archiver/api.env
ExecStart=/usr/bin/node /srv/archiver/apps/server/dist/index.js
Restart=on-failure
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/srv/archiver-data

[Install]
WantedBy=multi-user.target
```

Do not start an additional realtime service for the same deployment; the entrypoint above already owns that listener. Do not expose port 8788 directly.

## Cloudflare Tunnel and WebSocket security

Map the web hostname to a local reverse proxy that serves the built SPA and forwards `/api` and `/health` to `127.0.0.1:8787`. The example assumes that proxy listens on port 8080. Keep the WebSocket hostname separate and mapped to realtime:

```yaml
tunnel: <tunnel-id>
credentials-file: /etc/cloudflared/<tunnel-id>.json

ingress:
  - hostname: vault.example.com
    service: http://127.0.0.1:8080
  - hostname: realtime.vault.example.com
    service: http://127.0.0.1:8788
  - service: http_status:404
```

Set `PUBLIC_ORIGIN=https://vault.example.com` and `REALTIME_PUBLIC_URL=wss://realtime.vault.example.com`. Cloudflare Tunnel carries WebSocket upgrade traffic, but it is not application authorization: keep Hocuspocus tickets short-lived, enforce project scope, reject direct client document writes, and retain HTTPS/WSS only. Protect the admin/API hostname with Cloudflare Access or another identity boundary where appropriate. Never publish the origin IP, bind tunnel services to `0.0.0.0`, place tunnel credentials in Git, or trust a client-supplied project ID.

## Verification commands

```sh
npm run build
npm test
npx tsx scripts/smoke.ts
```

Run backup/restore checks in a temporary directory and inspect `manifest.json` before deleting source data. Do not claim a recovery test until restore completes into new paths and the restored SQLite integrity/reference checks pass.
