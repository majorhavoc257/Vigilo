# Vigilo

Self-hosted uptime monitor for Unraid. It watches your Docker apps, websites, ports and DNS, shows a public status page, and has an API and embeds so other sites can show your status. Styled with the ZipCraft look (light, dark, sepia, slate and OLED).

## What's in Phase 1

- **Checks:** website (HTTP status), keyword on a page, Docker container (running and healthy), TCP port, ping, DNS record, and push (a script or cron job calls a URL).
- **Unraid:** reads the Docker socket to list your containers and adds a monitor for each in one go, plus an optional check of each app's WebUI link.
- **TLS:** certificate expiry shown for every HTTPS monitor.
- **Status page:** at `/`, grouped, with 90-day uptime bars and recent events. The admin dashboard is at `/admin`.
- **Embeds:** `embed.js` (pill, card or list), status and uptime badges, an iframe, or raw JSON. You can limit which sites may embed.
- **API:** REST at `/api/v1` with scoped API keys (read, or read and write), live updates over Server-Sent Events, and an OpenAPI spec at `/api/v1/openapi.json`.
- **Accounts:** an admin account with two-factor sign-in (TOTP), plus viewer accounts for friends and family.
- **Storage:** one SQLite file in `/data`.

Alerts (Discord, email and so on) are not in Phase 1; the up and down events are already recorded and streamed, ready for them.

## Run on Unraid

1. The GitHub Action builds `ghcr.io/majorhavoc257/vigilo:latest` on every push to `main`. The repo is private, so the image is private too: either make the package public (GitHub → Packages → vigilo → Package settings → Change visibility), or run `docker login ghcr.io` on Unraid with a token that has `read:packages`.
2. Copy `unraid/vigilo.xml` to `/boot/config/plugins/dockerMan/templates-user/` on the flash drive, then on the Docker tab choose **Add Container** and pick **vigilo** from the template list.
3. Open `http://<unraid-ip>:3100/admin`, create your admin account, and choose **Add Unraid apps**.
4. Point `uptime.lumavault.net` at port 3100 through your tunnel or reverse proxy, and set **Settings → Public address** to `https://uptime.lumavault.net`.

Or with Compose: `docker compose up -d` (see `docker-compose.yml`).

## Embed on another site

```html
<script src="https://uptime.lumavault.net/embed.js" data-style="card" async></script>
```

`data-style`: `pill`, `card` or `list`. `data-theme`: `auto`, `light` or `dark`. `data-monitors="1,4"` limits it to certain monitors.

Badges: `/badge/<id>/status.svg` and `/badge/<id>/uptime.svg?window=30d`.

## API

```bash
curl -H "Authorization: Bearer vgl_..." https://uptime.lumavault.net/api/v1/monitors
curl -X POST -H "Authorization: Bearer vgl_..." -H "content-type: application/json" \
  -d '{"name":"Plex","type":"docker","config":{"container":"plex"}}' \
  https://uptime.lumavault.net/api/v1/monitors
```

Make keys under **API & embeds**. The full list of endpoints is in `/api/v1/openapi.json`.

## Develop

```bash
npm install
npm run dev        # API on :3100, UI on :5173 with hot reload
npm test
npm run build && npm start
```

Needs Node 22.13 or newer (uses the built-in `node:sqlite`).

| Env var | Default | |
| --- | --- | --- |
| `PORT` | `3100` | HTTP port |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where the database lives |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker API socket |
| `LOG_LEVEL` | `info` | |
