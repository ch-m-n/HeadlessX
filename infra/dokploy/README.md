# HeadlessX on Dokploy

This is a Dokploy-friendly Compose stack for HeadlessX. It runs the same
services as `infra/docker/docker-compose.yml`, but is adapted for Dokploy:

- all services start without Docker Compose profiles
- no host port publications; Dokploy/Traefik routes domains to container ports
- no fixed `container_name`, so the stack can coexist with other projects
- log rotation on every service

## 1. Create the Dokploy application

1. Fork or use this repository (`ch-m-n/HeadlessX` is a fork of
   `SaifyXPRO/HeadlessX`).
2. In Dokploy create **Compose** → **Docker Compose**.
3. Provider: GitHub, repository: your fork, branch: `main`.
4. Compose path: `infra/dokploy/docker-compose.yml`.
5. Open **Environment** and paste the variables from `.env.example`, with real
   random secrets.
6. Add the domains below in the app's **Domains** tab, then deploy.

### Domains

| Purpose | Service | Container port | Example |
| --- | --- | --- | --- |
| Dashboard | `web` | `3000` | `https://headlessx.example.com` |
| API (n8n, MCP, curl) | `api` | `8000` | `https://headlessx-api.example.com` |
| noVNC, optional | `api` | `6080` | `https://headlessx-vnc.example.com` |

Keep HTTPS enabled. The API is protected by `x-api-key`; the dashboard is
meant to be the admin surface.

### Host ports and multiple stacks

Run **one Dokploy Compose application per HeadlessX instance**. Do not put two
HeadlessX copies into the same Compose file: service names, Postgres, Redis,
volumes and the `api`/`web` DNS names would collide.

Each Dokploy Compose app is started with its own `docker compose -p <app-name>`
project, so images, containers, volumes and the default network are already
isolated. Two remaining shared resources need attention:

1. **Host ports** — container ports are fixed (`web=3000`, `api=8000`,
   `vnc=6080`) because Dokploy domains target them. Host ports are optional and
   configurable.
2. **`dokploy-network` DNS aliases** — when a domain is added, Dokploy attaches
   the selected service to the shared `dokploy-network`. Two stacks with an
   `api` service can then both answer to the DNS name `api`, so the dashboard of
   stack A may reach stack B's API. Enable **Isolated Deployments** in every
   HeadlessX app (Dokploy → app → Advanced). Dokploy then creates a per-app
   network, attaches Traefik to it, and service names no longer collide.

By default the host ports are left unset. Docker then picks a random loopback
port for each stack, which is enough when you use Dokploy domains and cannot
collide. To use fixed host ports, set unique values per stack in the Dokploy
app's **Environment** tab (Dokploy writes them to the `infra/dokploy/.env` used
by `docker compose --env-file`; editing `.env.example` in the repo does not
change a deployed app):

```env
# Keep 127.0.0.1 unless you have a firewall/reverse proxy in front.
BIND_ADDRESS=127.0.0.1

# Unique per stack on the same VPS
API_HOST_PORT=38473
WEB_HOST_PORT=34872
VNC_WEB_HOST_PORT=36080
```

Example for a second stack on the same VPS:

```env
BIND_ADDRESS=127.0.0.1
API_HOST_PORT=38474
WEB_HOST_PORT=34873
VNC_WEB_HOST_PORT=36081
```

- Dokploy domains still work independently of these host ports; use one unique
  hostname per stack (for example `hx1-api`, `hx2-api`).
- If you only use domains, do not set the `*_HOST_PORT` variables at all.
- Each app gets its own `browser_profile` volume, so Facebook/Shopee logins are
  not shared between instances.
- Do not expose `WEB_HOST_PORT` or `VNC_WEB_HOST_PORT` publicly without
  authentication: the dashboard has no built-in login and noVNC grants control
  of the logged-in browser. Use a firewall, Cloudflare Access, or a VPN.
- Postgres and Redis are never published; each stack has its own private
  Compose network and volumes.

## 2. First boot

The first deploy builds the API and web images and downloads the Camoufox
browser bundle, so it takes several minutes and needs roughly 10 GB of free
disk (20 GB recommended).

Check the API from any machine:

```bash
curl -fsS https://headlessx-api.example.com/api/health
```

Expected: `{"status":"online", ...}`.

### Create an API key for n8n

Open `https://headlessx.example.com` → **API Keys** → create a key named
`n8n`. Copy the `hx_...` value; it is shown once.

If you prefer curl, use the **internal dashboard key** (not the key you just
created):

```bash
curl -fsS -X POST https://headlessx-api.example.com/api/keys \
  -H "x-api-key: $DASHBOARD_INTERNAL_API_KEY" \
  -H "content-type: application/json" \
  -d '{"name":"n8n"}'
```

Response:

```json
{"success":true,"key":"hx_..."}
```

Verify it:

```bash
curl -fsS -X POST https://headlessx-api.example.com/api/operators/website/scrape/content \
  -H "x-api-key: hx_your_key" \
  -H "content-type: application/json" \
  -d '{"url":"https://example.com"}'
```

## 3. Connect n8n

Use an **HTTP Request** node:

- Method: `POST`
- URL: `https://headlessx-api.example.com/api/operators/website/scrape/content`
- Header: `x-api-key: hx_...` (Header Auth credential is recommended)
- Body (JSON): `{"url":"https://example.com"}`

The response contains `url`, `title`, `markdown`, and `metadata`.

Other useful routes:

| Task | Method + path |
| --- | --- |
| Fast HTML (no JS) | `POST /api/operators/website/scrape/html` |
| JS-rendered HTML | `POST /api/operators/website/scrape/html-js` |
| Markdown content | `POST /api/operators/website/scrape/content` |
| Screenshot (JPEG) | `POST /api/operators/website/scrape/screenshot` |
| Link discovery | `POST /api/operators/website/map` |
| Queue-backed crawl | `POST /api/operators/website/crawl` |
| MCP (Streamable HTTP) | `ALL /mcp` |

All routes except `/api/health` require the `x-api-key` header.

### Community node (`n8n-nodes-headlessx`)

The published npm node is v2.0.1 and still calls the old HeadlessX v2.0 paths
(`/api/website/*`, `/api/google-serp/*`, `/api/status`) with
`Authorization: Bearer <key>`. This fork exposes those as compatibility aliases
and accepts bearer tokens, so the installed node works without rebuilding n8n.

Create a **HeadlessX API** credential:

| Field | Value |
| --- | --- |
| Base URL | `https://headlessx-api.example.com` (no `/api`) |
| API Token | `hx_...` from the dashboard API Keys page |

Use the **HeadlessX** node:

- **Website → Extract Content** returns `markdown`, `title`, `metadata`.
- **Website → Extract HTML / Extract HTML (JS)** returns `html` (also mirrored
  into `data` for the old node).
- **Website → Take Screenshot** returns a JPEG binary in `data`.
- **Google SERP → Search** works after the one-time cookie bootstrap below.
- **Proxy** operations work.
- **Profile** operations return `501`: browser profiles were removed in v2.1.

The compatibility endpoints are:

| Old path | Current path |
| --- | --- |
| `POST /api/website/html` | `POST /api/operators/website/scrape/html` |
| `POST /api/website/html-js` | `POST /api/operators/website/scrape/html-js` |
| `POST /api/website/content` | `POST /api/operators/website/scrape/content` |
| `POST /api/website/screenshot` | `POST /api/operators/website/scrape/screenshot` |
| `POST /api/google-serp/search` | `POST /api/operators/google/ai-search/search` |
| `GET /api/status` | `GET /api/health` |

New workflows should still prefer the `/api/operators/*` routes or the MCP
endpoint.

## 4. Google AI Search (optional)

The shared browser profile must be bootstrapped once:

1. Open the Google AI Search operator in the dashboard.
2. Click **Build Cookies**.
3. Open the noVNC domain, sign in with `HEADLESSX_VNC_PASSWORD`, solve any
   Google/reCAPTCHA prompt.
4. Click **Stop Browser** to persist the profile in the `browser_profile`
   volume.

CAPTCHA model files are not shipped in the repo. Without them some
reCAPTCHA-heavy flows are weaker, but the website operator still works.

## 5. Operations

```bash
# inside Dokploy: redeploy after pulling upstream changes
docker compose -f infra/dokploy/docker-compose.yml config   # local validation
```

- Data lives in the `pgdata`, `browser_profile`, `yt_engine_tmp`, and
  `api_models` volumes.
- `postgres` and `redis` are only reachable inside the Compose network.
- Crawl endpoints require the `worker` and `redis` services; this stack runs
  both.
- ARM64 hosts: the upstream `html-to-md` Dockerfile hardcoded
  `GOARCH=amd64`. This fork builds it for the native build architecture, so
  the service also starts on ARM VPS hosts.
- Minimum sizing: 4 GB RAM / 10 GB disk. 8 GB RAM or more is strongly
  recommended once Camoufox, the worker, and yt-engine are all running.

## Updating the fork

```bash
git remote add upstream https://github.com/SaifyXPRO/HeadlessX.git  # once
git fetch upstream
git merge upstream/main
git push origin main
```

Then redeploy the Dokploy application.
