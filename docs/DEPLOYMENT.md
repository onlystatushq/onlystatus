# Deployment Guide

Complete guide for deploying OnlyStatus, a self-hosted synthetic monitoring platform.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Quick Start](#quick-start)
3. [First Login](#first-login)
4. [Configuration Reference](#configuration-reference)
5. [Production Deployment](#production-deployment)
6. [Private Locations](#private-locations)
7. [Monitoring Types](#monitoring-types)
8. [Upgrading](#upgrading)
9. [Backup & Restore](#backup--restore)
10. [Troubleshooting](#troubleshooting)

---

## Prerequisites

- **Docker** 24.0+ with **Docker Compose** v2 (2.24 or newer for `docker-compose.prod.yml`)
- **4 GB RAM** minimum, **6 GB recommended** (Tinybird-local alone uses ~1.5-2 GB at steady state)
- **10 GB disk** for images and data
- **x86_64 architecture** (Tinybird analytics does not support ARM natively; Apple Silicon users need Rosetta/QEMU)

### Resource Breakdown

| Service | Typical Usage | Limit (prod overlay) |
|---------|--------------|---------------------|
| Tinybird-local | ~1.5-2 GB | 2 GB |
| Dashboard (Next.js) | ~200-400 MB | 1 GB |
| Status Page (Next.js) | ~200-400 MB | 512 MB |
| Workflows (Hono) | ~150 MB | 512 MB |
| Server (Hono) | ~100 MB | 512 MB |
| libSQL | ~50-100 MB | 512 MB |
| Checker (Go) | ~30 MB | 256 MB |
| Private Location (Go) | ~30 MB | 256 MB |

Tinybird is the dominant consumer. If you are running on a VPS with limited RAM, make sure it has at least 2 GB available for Tinybird or the process will be OOM-killed and analytics will stop working.

The production overlay (`docker-compose.prod.yml`) sets `mem_limit` for each service. These use standalone compose syntax, not Swarm-mode `deploy.resources.limits`.

Verify your setup:

```sh
docker --version    # Docker 24.0+
docker compose version  # v2.x
```

## Quick Start

```sh
git clone https://github.com/onlystatushq/onlystatus.git && cd onlystatus
./setup.sh && docker compose up -d
```

The `setup.sh` script generates `.env.docker` with random secrets. If you prefer to configure manually:

```sh
cp .env.docker.example .env.docker
sed -i "s|^AUTH_SECRET=$|AUTH_SECRET=$(openssl rand -base64 32)|" .env.docker
sed -i "s|^TOTP_ENCRYPTION_KEY=$|TOTP_ENCRYPTION_KEY=$(openssl rand -hex 32)|" .env.docker
sed -i "s|^CRON_SECRET=change-me-to-a-random-string$|CRON_SECRET=$(openssl rand -base64 32)|" .env.docker
docker compose up -d
```

First startup takes a few minutes while Docker builds the images and initializes the databases. Monitor progress with:

```sh
docker compose ps
docker compose logs -f
```

Once all services are healthy:
- **Dashboard**: http://localhost:3002
- **Status Pages**: http://localhost:3003

## First Login

1. Open the dashboard at http://localhost:3002
2. Click **Register** and create your account
3. A workspace is created automatically for first-time users
4. You're ready to create monitors, status pages, and configure alerts

After creating your account, you may want to disable public registration:

```sh
# In .env.docker, set:
ALLOW_PUBLIC_REGISTRATION=false
```

Then restart the stack:

```sh
docker compose up -d
```

## Configuration Reference

All configuration is done through `.env.docker`. Copy `.env.docker.example` as your starting point.

### Required

| Variable | Description | Default |
|----------|-------------|---------|
| `AUTH_SECRET` | Session encryption key. Generate with `openssl rand -base64 32` | _(none, must set)_ |
| `SELF_HOST` | Must be `"true"` for self-hosted deployments | `"true"` |
| `CRON_SECRET` | Auth token for the cron scheduler | `change-me-to-a-random-string` |

### Authentication

| Variable | Description | Default |
|----------|-------------|---------|
| `ALLOW_PUBLIC_REGISTRATION` | Allow new users to register | `true` |
| `TOTP_ENCRYPTION_KEY` | Encryption key for TOTP 2FA secrets. Generate with `openssl rand -hex 32` | _(none)_ |
| `TOTP_KEY_VERSION` | Key version identifier for TOTP rotation | `v1` |
| `NEXTAUTH_URL` | Public URL for auth callbacks (set when behind a reverse proxy) | _(unset)_ |

#### WebAuthn / Passkeys

WebAuthn requires HTTPS in production. Browsers refuse passkey operations on plain HTTP. The only exception is `localhost`, where browsers allow HTTP as a development convenience (this is part of the WebAuthn spec, not a workaround).

For production behind a reverse proxy:

1. Set `NEXTAUTH_URL` to your dashboard's public HTTPS URL (e.g., `https://status.example.com`)
2. Ensure your reverse proxy terminates TLS before the dashboard
3. The relying party ID is derived automatically from the `NEXTAUTH_URL` hostname

If passkey registration or login fails, check:
- `NEXTAUTH_URL` matches the exact URL users visit (protocol, hostname, port)
- Your reverse proxy passes the `Host` and `X-Forwarded-Proto` headers correctly
- The TLS certificate is valid (self-signed certs may cause issues with some browsers)

### Internal Services

These connect services within the Docker network. Change only if you've modified the compose service names.

| Variable | Description | Default |
|----------|-------------|---------|
| `DATABASE_URL` | libSQL connection URL | `http://libsql:8080` |
| `CHECKER_URL` | Checker service URL | `http://checker:8080` |
| `WORKFLOWS_URL` | Workflows service URL (used by checker and private-location for notifications) | `http://workflows:3000` |
| `TINYBIRD_URL` | Tinybird analytics URL | `http://tinybird-local:7181` |

### Public URLs

These `NEXT_PUBLIC_*` variables are **runtime-configurable**. The Docker images are environment-agnostic, so changing these values only requires a container restart, not a rebuild.

| Variable | Description | Default |
|----------|-------------|---------|
| `NEXT_PUBLIC_URL` | Dashboard's public URL (what users see in their browser) | `http://localhost:3002` |
| `NEXT_PUBLIC_STATUS_PAGE_BASE_URL` | Status page base URL | `http://localhost:3003` |
| `NEXT_PUBLIC_SHOW_GITHUB_NAV` | Show GitHub repo link in the nav bar | `true` |
| `NEXT_PUBLIC_GITHUB_URL` | GitHub repo URL for the nav link | `https://github.com/onlystatushq/onlystatus` |
| `NEXT_PUBLIC_ALLOW_PUBLIC_REGISTRATION` | Show registration form on login page | `true` |
| `STATUS_PAGE_DOMAIN` | Optional. Enables subdomain-based status page routing (e.g., `pages.example.com` enables `mypage.pages.example.com`). Requires wildcard DNS and TLS. | `localhost` |

### Status Page

These are read by the status-page service only. With `docker-compose.prod.yml` they go into `.env.status-page` (the status page does not load `.env.docker` there), with `docker-compose.yaml` into `.env.docker`.

| Variable | Description | Default |
|----------|-------------|---------|
| `STATUS_PAGE_AUTH_SECRET` | Secret for status page viewer sessions (pages restricted by email domain) and for the access cookie of password protected pages. Generate with `openssl rand -base64 32`. Falls back to `AUTH_SECRET` with a startup warning | _(falls back to `AUTH_SECRET`)_ |
| `STATUS_PAGE_AUTH_URL` | Optional fixed origin for sign-in links of email-domain pages (e.g. `https://pages.example.com`). Leave unset when pages use several hostnames (custom domains): the origin is then taken from the request host. `NEXTAUTH_URL` is ignored by the status page | _(request host)_ |
| `STATUS_PAGE_ALLOWED_PAGES` | Comma-separated slugs or custom domains this instance may serve. Every other page answers "not found", in HTML and in the API | _(all pages)_ |
| `STATUS_PAGE_PATH_ROUTING` | Set to `false` to serve pages only on a hostname that selects them (subdomain or custom domain), never as `/<slug>` on the base domain | `true` |

See [Exposing a Status Page to the Internet](#exposing-a-status-page-to-the-internet) for how to combine them.

### Email (Optional)

Required for email notifications and alerts.

| Variable | Description | Default |
|----------|-------------|---------|
| `SMTP_HOST` | SMTP server hostname | _(unset)_ |
| `SMTP_PORT` | SMTP server port | `587` |
| `SMTP_USER` | SMTP username | _(unset)_ |
| `SMTP_PASS` | SMTP password | _(unset)_ |
| `SMTP_FROM` | Sender email address | _(unset)_ |

### Port Overrides (Optional)

Override default ports if they conflict with other services on your host. Port overrides go in `.env` (not `.env.docker`), because Docker Compose reads `.env` for port bindings. Copy `.env.example` to `.env` and uncomment the ports you need to change.

```sh
cp .env.example .env
```

| Variable | Description | Default |
|----------|-------------|---------|
| `LIBSQL_HTTP_PORT` | libSQL HTTP API port | `8080` |
| `LIBSQL_GRPC_PORT` | libSQL gRPC port | `5001` |
| `TINYBIRD_PORT` | Tinybird analytics port | `7181` |
| `SERVER_PORT` | API server port | `3001` |
| `DASHBOARD_PORT` | Dashboard port | `3002` |
| `STATUS_PAGE_PORT` | Status page port | `3003` |
| `CHECKER_PORT` | Checker port | `8082` |
| `PRIVATE_LOCATION_PORT` | Private location ingest port | `8081` |

## Production Deployment

For production, you need TLS termination via a reverse proxy. OnlyStatus exposes two web-facing services:

- **Dashboard** on port 3002 (or `DASHBOARD_PORT`)
- **Status Page** on port 3003 (or `STATUS_PAGE_PORT`)

Update `.env.docker` with your production URLs:

```sh
NEXT_PUBLIC_URL=https://status.example.com
NEXT_PUBLIC_STATUS_PAGE_BASE_URL=https://pages.example.com
NEXTAUTH_URL=https://status.example.com
```

Status pages are accessed by path (`pages.example.com/myapp`) or by custom domain (configured per page in the dashboard). No additional env vars are needed for this.

If you want subdomain-based routing (`myapp.pages.example.com`), also set `STATUS_PAGE_DOMAIN=pages.example.com` and configure wildcard DNS + TLS for that domain. This is optional.

Use the production compose file. It is standalone (pre-built images, resource limits, log rotation, a least-privilege status page) and is not meant to be layered on top of `docker-compose.yaml`:

```sh
docker compose -f docker-compose.prod.yml up -d
```

### TLS with Traefik

If Traefik is already running on your host, add labels to the dashboard and status-page services. Create a `docker-compose.traefik.yml` overlay:

```yaml
networks:
  traefik_network:
    external: true

services:
  dashboard:
    networks:
      - traefik_network
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.onlystatus-dashboard.rule=Host(`status.example.com`)"
      - "traefik.http.routers.onlystatus-dashboard.entrypoints=websecure"
      - "traefik.http.routers.onlystatus-dashboard.tls.certresolver=letsencrypt"
      - "traefik.http.services.onlystatus-dashboard.loadbalancer.server.port=3000"

  status-page:
    networks:
      - traefik_network
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.onlystatus-statuspage.rule=Host(`pages.example.com`) || HostRegexp(`^.+\\.pages\\.example\\.com$$`)"
      - "traefik.http.routers.onlystatus-statuspage.entrypoints=websecure"
      - "traefik.http.routers.onlystatus-statuspage.tls.certresolver=letsencrypt"
      - "traefik.http.routers.onlystatus-statuspage.tls.domains[0].main=pages.example.com"
      - "traefik.http.routers.onlystatus-statuspage.tls.domains[0].sans=*.pages.example.com"
      - "traefik.http.services.onlystatus-statuspage.loadbalancer.server.port=3000"
      - "traefik.docker.network=traefik_network"
```

The status-page router uses `HostRegexp` to match wildcard subdomains (e.g., `mypage.pages.example.com`). The `tls.domains` labels tell Traefik to request a wildcard certificate via your DNS challenge provider. Wildcard certs require a DNS-01 challenge, not HTTP-01. If your certresolver only supports HTTP-01, use a single `Host()` rule with `STATUS_PAGE_DOMAIN` set to the exact hostname and access status pages by path (e.g., `pages.example.com/mypage`).

Then start with the overlay:

```sh
docker compose -f docker-compose.prod.yml -f docker-compose.traefik.yml up -d
```

### TLS with nginx

Example nginx configuration:

```nginx
server {
    listen 443 ssl http2;
    server_name status.example.com;

    ssl_certificate     /etc/letsencrypt/live/status.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/status.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3002;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

# Status pages: base domain + wildcard subdomains
server {
    listen 443 ssl http2;
    server_name pages.example.com *.pages.example.com;

    ssl_certificate     /etc/letsencrypt/live/pages.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/pages.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3003;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Both `Host` and `X-Forwarded-Host` must carry the hostname the visitor used. The status-page service reads them to determine which status page to serve, and it only serves that page's data on that hostname (see [Exposing a Status Page to the Internet](#exposing-a-status-page-to-the-internet)). For wildcard subdomains, you need a wildcard certificate (use certbot with DNS challenge: `certbot certonly --dns-<provider> -d pages.example.com -d *.pages.example.com`).

### TLS with Caddy

Caddy handles TLS automatically:

```
status.example.com {
    reverse_proxy localhost:3002
}

pages.example.com, *.pages.example.com {
    reverse_proxy localhost:3003
}
```

For wildcard subdomains, Caddy needs a DNS challenge provider configured for automatic certificate issuance. See the [Caddy ACME DNS documentation](https://caddyserver.com/docs/automatic-https#dns-challenge) for setup.

### How Status Page Routing Works

Status pages can be accessed in three ways:

| Method | URL Pattern | Example |
|--------|------------|---------|
| **Path-based** | `pages.example.com/<slug>` | `pages.example.com/myapp` |
| **Subdomain** | `<slug>.pages.example.com` | `myapp.pages.example.com` |
| **Custom domain** | Any domain you own | `status.yourcompany.com` |

Path-based routing works out of the box with no extra configuration. Subdomain routing requires a wildcard DNS record (`*.pages.example.com`) and a wildcard TLS certificate (see the reverse proxy examples above). The `STATUS_PAGE_DOMAIN` env var tells the status-page service which domain to extract subdomains from.

### Custom Domains for Status Pages

To use a fully custom domain (e.g., `status.yourcompany.com`) for a specific status page:

1. **DNS**: Create a CNAME or A record pointing `status.yourcompany.com` to your OnlyStatus server
2. **Reverse proxy**: Add the custom domain to your proxy config, routing to port 3003 (or `STATUS_PAGE_PORT`). The `Host` / `X-Forwarded-Host` header must be passed through.
3. **TLS**: Ensure your reverse proxy can issue a certificate for the custom domain (via HTTP-01 challenge or DNS challenge)
4. **Dashboard**: Go to the status page settings and enter `status.yourcompany.com` in the custom domain field

The status-page service matches incoming requests against the `custom_domain` column in the database. If no match is found, it falls back to slug-based lookup. All four steps are required, as the reverse proxy must route the traffic AND the app must know which status page to serve for that domain.

**Traefik example** for adding a custom domain to an existing setup:

```yaml
# Add to your status-page router rule:
- "traefik.http.routers.onlystatus-statuspage.rule=Host(`pages.example.com`) || Host(`status.yourcompany.com`) || HostRegexp(`^.+\\.pages\\.example\\.com$$`)"
```

**nginx example**:

```nginx
# Add a new server block or extend the existing server_name:
server {
    listen 443 ssl http2;
    server_name status.yourcompany.com;

    ssl_certificate     /etc/letsencrypt/live/status.yourcompany.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/status.yourcompany.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3003;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Exposing a Status Page to the Internet

A status page is usually the only part of OnlyStatus that strangers can reach. Treat it as the public edge of the installation and keep everything else off that edge.

#### What the status page enforces

- **One hostname, one page.** On a hostname that selects a page (subdomain or custom domain) only that page is served, by the HTML routes and by the API. Asking for another page there answers "not found".
- **Access control in the API.** Password and email-domain restrictions are checked by the data API itself, not only when rendering HTML. Without a valid password cookie or viewer session, the API returns nothing for a restricted page.
- **Only the status page API.** The status-page service does not serve the dashboard API or the dashboard login.
- **Public payloads carry no monitor configuration.** Target URLs, request settings and assertions of your monitors are not part of what a status page sends to visitors.

Path routing (`pages.example.com/<slug>`) makes every page reachable on the base domain by design. If that is not what you want, turn it off (below).

#### The reverse proxy must set the host headers

The page binding trusts the hostname of the request. The status page reads it from `X-Forwarded-Host`, falling back to `Host`.

- The proxy in front of the status page must **set or overwrite `X-Forwarded-Host`** with the hostname the visitor used, and must **pass the same hostname as `Host`**. Traefik and Caddy do both by default. A proxy that passes a `X-Forwarded-Host` sent by the client through unchanged lets that client choose the host, including the host that login redirects point to. nginx needs `proxy_set_header Host $host;` and `proxy_set_header X-Forwarded-Host $host;` (see the examples above).
- Never publish the status page port directly next to a proxy. A client that can reach the service without the proxy chooses these headers itself. With the proxy on the same host set `STATUS_PAGE_BIND=127.0.0.1` in `.env` (an IPv6 address needs brackets, `[::1]`; by default `docker-compose.prod.yml` publishes the port on all interfaces), or remove the port mapping when the proxy reaches the container over a Docker network.
- A proxy that only sets `X-Forwarded-Host` and rewrites `Host` to the upstream address breaks hostname routing when `STATUS_PAGE_PATH_ROUTING=false`.

#### Password protected pages

- After the correct password a visitor gets an access cookie. It holds a token derived from the password, is not readable by scripts and stops working when the password changes.
- **Set `STATUS_PAGE_AUTH_SECRET` for password pages as well.** With it the token cannot be computed from a guessed password. Without it the token only depends on the page and its password.
- Wrong passwords are limited to 10 per client and page in 10 minutes. The counter is kept in memory per container.
  - The client is the address your reverse proxy reports: `X-Real-IP` when set, otherwise the last entry of `X-Forwarded-For`. Earlier entries of that header come from the client and are ignored.
  - This assumes one proxy in front of the status page. Behind a second hop (a CDN) every visitor of that hop shares a counter, unless your proxy sets `X-Real-IP` to the real client address.
  - Without a proxy all visitors share one counter with a limit of 100. Anyone can then lock the page for everybody for 10 minutes by sending 100 wrong passwords, and without `STATUS_PAGE_AUTH_SECRET` that also locks out visitors who are already signed in. Another reason not to publish the port directly.
  - Add a rate limit at the proxy as a second line (see the recommended proxy rules below).
- A link with `?pw=<password>` still opens the page. The password ends up in proxy logs and browser history, so prefer the login screen and use such links only for feed readers.

#### Limit what an instance serves

| Goal | Setting |
|------|---------|
| Serve only selected pages from this instance | `STATUS_PAGE_ALLOWED_PAGES=public-page,status.yourcompany.com` |
| Never serve pages by path on the base domain | `STATUS_PAGE_PATH_ROUTING=false` |

Both are enforced for HTML and API alike, and both default to the previous behaviour (all pages, path routing on).

**Example: a public page and an internal page at different exposure levels.** Run two status-page instances from the same image and database. Each one only serves its own page, so a mistake in the proxy configuration cannot cross the two. As an overlay (`docker compose -f docker-compose.prod.yml -f docker-compose.pages.yml up -d`):

```yaml
# docker-compose.pages.yml
services:
  # Reachable from the internet
  status-page:
    environment:
      - STATUS_PAGE_ALLOWED_PAGES=status.yourcompany.com
      - STATUS_PAGE_PATH_ROUTING=false

  # Same image, only reachable from your internal network / VPN
  status-page-internal:
    extends:
      file: docker-compose.prod.yml
      service: status-page
    container_name: onlystatus-status-page-internal
    ports: !override
      - "127.0.0.1:3004:3000"
    environment:
      - STATUS_PAGE_ALLOWED_PAGES=internal.yourcompany.lan
      - STATUS_PAGE_PATH_ROUTING=false
      - NEXT_PUBLIC_STATUS_PAGE_BASE_URL=https://internal.yourcompany.lan
```

Container health checks keep working with path routing off, they request `/api/env`.

Point the public proxy host at the first instance and the internal one at the second. The public instance answers "not found" for the internal page no matter which hostname, path or API call is used.

#### Keep the rest off the public listener

- Serve the **dashboard**, the **REST API** (`server`) and the **private-location ingest** on a different listener (internal address, VPN, or at least a separate proxy entrypoint with an IP allowlist) from the one that serves public status pages. A public status page does not need any of them to be reachable.
- Do not publish the ports of `libsql`, `tinybird-local`, `workflows` or `checker` at all.

#### Recommended proxy rules for a public status page host

Allow only what a status page uses and deny everything else:

| Allow | Purpose |
|-------|---------|
| `/` and the page routes (`/events`, `/events/...`, `/monitors`, `/monitors/...`, `/login`, `/verify/...`, `/unsubscribe/...`, with a `/<slug>` prefix when path routing is used) | HTML |
| `/_next/static/` | Assets |
| `/api/trpc/edge/statusPage.*` | Status page API |
| `/feed/rss`, `/feed/atom`, `/feed/json`, `/badge`, `/badge/v2` (with the same `/<slug>` prefix under path routing) | Feeds and badges |
| `/favicon.ico`, `/robots.txt`, `/api/env` | Misc |

Deny in particular:

- `/api/auth/` unless you use email-domain restricted pages (it is only needed for their sign-in).
- `/_next/image` (the image optimizer is disabled in the status page, there is no reason to route it).
- Any other `/api/` path.

Also configure at the proxy:

- A request rate limit and a concurrent request limit per client IP, and a small request body limit (64 KB is plenty).
- Removal of the `x-middleware-rewrite` response header (it shows the internal rewrite target).

#### Container hardening

`docker-compose.prod.yml` runs the status page with least privilege: its own Docker network that only reaches `libsql` and `tinybird-local`, its own optional env file (`.env.status-page`) instead of the shared `.env.docker`, a read-only root filesystem and no capabilities. If you write your own compose file or Kubernetes manifests, keep those properties: the public container should not hold `AUTH_SECRET`, `CRON_SECRET` or `TOTP_ENCRYPTION_KEY`, and should not be able to open connections to the dashboard, API, workflows or checker.

Known limitation: the status page reads analytics with the Tinybird token from the shared `tinybird-auth` volume, which is the workspace admin token of the local Tinybird instance. A read-only token for the status page is not wired up yet. The token is only usable from networks that can reach `tinybird-local`.

#### Pin and rebuild images

- Build with the commit recorded in the image: `docker build --build-arg GIT_SHA=$(git rev-parse HEAD) -f apps/status-page/Dockerfile .` sets the `org.opencontainers.image.revision` label.
- In production reference images by digest (`image: ghcr.io/onlystatushq/onlystatus/status-page@sha256:...`) instead of `:latest`, so a restart never pulls different code than the one you tested.
- Rebuild and redeploy at least monthly, and right away for security releases of Next.js.

## Private Locations

Private locations let you deploy lightweight checker containers anywhere to monitor from multiple network vantage points.

### Creating a Location in the Dashboard

1. Go to **Settings > Private Locations** in the dashboard
2. Click **Create Location**
3. Give it a name and description (e.g., "EU Frankfurt", "US East Office")
4. Copy the generated token

### Deploying the Checker Container

Run the checker container on any Docker-capable machine:

```sh
docker run -d \
  --name onlystatus-checker \
  --restart unless-stopped \
  -e OPENSTATUS_KEY=<your-token> \
  -e OPENSTATUS_INGEST_URL=https://your-instance.com:8081 \
  ghcr.io/onlystatushq/onlystatus-private-checker:latest
```

Replace:
- `<your-token>` with the token from the dashboard
- `https://your-instance.com:8081` with the public URL of your private-location service (port 8081 by default, or your `PRIVATE_LOCATION_PORT`)

### Network Requirements

- The remote checker needs **outbound HTTPS** access to your OnlyStatus private-location endpoint
- No inbound ports are required on the checker machine
- The checker pulls work from the private-location service, executes checks, and pushes results back

### Using Private Locations in Monitors

Once the checker connects, the location appears in the dashboard. When creating or editing a monitor, select your private location(s) alongside or instead of the built-in local checker.

### Notifications for Private Location Monitors

Monitors checked exclusively via private locations are fully integrated with the notification system. When the private-location service receives a check result, it evaluates the status and forwards any status changes to the workflows service, which handles incident creation and notification dispatch (Slack, Discord, email, etc.). This requires `WORKFLOWS_URL` and `CRON_SECRET` to be set in the private-location service environment, which the default `docker-compose.yaml` handles automatically.

## Monitoring Types

OnlyStatus supports three types of synthetic checks:

### HTTP

Monitors web endpoints with configurable:
- Request method (GET, POST, HEAD, etc.)
- Expected status codes
- Request headers and body
- Response time thresholds
- TLS certificate validation

### TCP

Tests raw TCP connectivity to any host and port. Useful for monitoring:
- Database servers
- Mail servers
- Custom TCP services

### DNS

Validates DNS resolution. Checks that a domain resolves to the expected record values. Supports:
- A, AAAA, CNAME, MX, TXT, NS record types

## Upgrading

To update to the latest version:

```sh
cd onlystatus
git pull
docker compose up -d --build
```

The `--build` flag rebuilds images with the latest code. Database migrations run automatically via the `db-migrate` init container on every startup.

If using the production compose file (pre-built images):

```sh
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

### Upgrade notes: status page hardening

This release changes a few defaults. Check them before you upgrade:

- **Restricted pages are enforced by the API.** Nothing to do. Tools that read a password or email-domain page through `/api/trpc` have to send the same cookie or session as a browser.
- **`docker-compose.prod.yml` needs Docker Compose 2.24 or newer** (optional env files). Check with `docker compose version`.
- **`docker-compose.prod.yml`: the status page no longer loads `.env.docker`.** `setup.sh` only creates `.env.status-page` on new installations, so on an existing one create it yourself next to the compose file before you upgrade, and copy over what the status page uses:
  - `STATUS_PAGE_DOMAIN` if you use subdomain routing (without it subdomains stop resolving),
  - `STATUS_PAGE_AUTH_SECRET` and `SMTP_*` if you use email-domain pages (generate the secret with `openssl rand -base64 32`),
  - `DATABASE_AUTH_TOKEN` if your libSQL instance requires one,
  - `NOOP_UPTIME` / `WORKSPACES_LOOKBACK_30` if you had set them.
- **`docker-compose.prod.yml` is standalone.** If you still start it as an overlay (`-f docker-compose.yaml -f docker-compose.prod.yml`), switch to `-f docker-compose.prod.yml` only. As an overlay the status page keeps the shared env file and network.
- **Set `STATUS_PAGE_AUTH_SECRET`.** Where the status page still loads `.env.docker` (`docker-compose.yaml`), it falls back to `AUTH_SECRET` and logs a warning. With `docker-compose.prod.yml` there is nothing to fall back to: email-domain pages need the secret in `.env.status-page`. With a new secret, viewers of email-domain pages have to sign in once more.
- **The status page ignores `NEXTAUTH_URL` / `AUTH_URL`.** Sign-in links of email-domain pages use the request host, or `STATUS_PAGE_AUTH_URL` when set.
- **Password pages: visitors enter the password once more (v0.2.1).** The access cookie now holds a derived token instead of the password, so cookies from before the upgrade are no longer accepted. Set `STATUS_PAGE_AUTH_SECRET` for instances with password pages.
- **Health checks use `/api/env`** on the status page, so they also pass on an instance that serves no page on `localhost`. Adjust custom health checks that request `/`.
- **The status page API only serves `statusPage.*`.** Requests to other tRPC routers or to `/api/trpc/lambda` on the status page host return 404, and the dashboard API no longer includes `statusPage.*`.
- **Image optimizer disabled** in the dashboard and the status page (`/_next/image`). OnlyStatus never used it.

### Changing URLs without rebuilding

`NEXT_PUBLIC_*` variables are injected at runtime, not baked into the image at build time. If you only need to change URLs or toggle UI settings, update `.env.docker` and restart without `--build`:

```sh
docker compose up -d
```

## Backup & Restore

### Database (libSQL)

The application database is stored in the `onlystatus-libsql-data` Docker volume.

**Backup:**

```sh
docker run --rm \
  -v onlystatus-libsql-data:/data:ro \
  -v $(pwd)/backups:/backup \
  alpine tar czf /backup/libsql-backup-$(date +%Y%m%d).tar.gz -C /data .
```

**Restore:**

```sh
docker compose down
docker run --rm \
  -v onlystatus-libsql-data:/data \
  -v $(pwd)/backups:/backup \
  alpine sh -c "rm -rf /data/* && tar xzf /backup/libsql-backup-YYYYMMDD.tar.gz -C /data"
docker compose up -d
```

### Analytics (Tinybird)

Analytics data is stored in the `onlystatus-tinybird-data` volume.

**Backup:**

```sh
docker run --rm \
  -v onlystatus-tinybird-data:/data:ro \
  -v $(pwd)/backups:/backup \
  alpine tar czf /backup/tinybird-backup-$(date +%Y%m%d).tar.gz -C /data .
```

**Restore:** Same pattern as libSQL, using the `onlystatus-tinybird-data` volume name.

### Uploads

User-uploaded files (logos, favicons) are stored in the `onlystatus-uploads` volume. Back up with the same `tar` approach using volume name `onlystatus-uploads`.

### Automated Backups

For scheduled backups, add a cron job on the host:

```sh
# Daily at 2 AM
0 2 * * * cd /path/to/onlystatus && docker run --rm -v onlystatus-libsql-data:/data:ro -v /path/to/backups:/backup alpine tar czf /backup/libsql-$(date +\%Y\%m\%d).tar.gz -C /data .
```

## Troubleshooting

### Services Not Starting

Check which services are unhealthy:

```sh
docker compose ps
```

View logs for a specific service:

```sh
docker compose logs <service-name>
```

The startup chain is strict. If an upstream service fails, everything downstream stays waiting:

```
libsql (healthy) -> db-migrate (exit 0) -> workflows (healthy) -> server (healthy) -> dashboard, status-page, private-location
tinybird-local (healthy) -> tinybird-deploy (exit 0) -> checker
cron -> workflows (healthy)
```

**Common causes:**
- **libsql won't start**: Port 8080 conflict. Set `LIBSQL_HTTP_PORT` to a different port.
- **db-migrate fails**: Check that libsql is healthy first. The migrate container needs libsql running.
- **workflows/server stuck on "starting"**: Usually means db-migrate hasn't completed. Check its logs.

### Tinybird Deploy Timeout

On first startup, Tinybird initializes its workspace which can take 60+ seconds. The deploy script retries automatically (up to 60 attempts). If it still fails:

```sh
# Check tinybird-local health
docker compose logs tinybird-local

# Restart just the deploy
docker compose restart tinybird-deploy
```

The Tinybird image is `linux/amd64` only. On ARM hosts (Apple Silicon), Docker uses QEMU emulation which is significantly slower. Allow extra time for initialization.

### Dashboard Shows No Data

If the dashboard loads but shows no monitoring data:

1. **Check Tinybird token**: The auth token is generated at Tinybird startup and shared via a Docker volume. If the volume was recreated but the dashboard wasn't restarted, it may have a stale token.

   ```sh
   docker compose restart dashboard status-page
   ```

2. **Check the checker is running**: Monitoring data flows through the checker to Tinybird.

   ```sh
   docker compose ps checker
   docker compose logs checker
   ```

3. **Check cron is triggering**: The cron container dispatches checks on schedule.

   ```sh
   docker compose logs cron
   ```

### Private Location Not Connecting

If a remote checker doesn't appear in the dashboard:

1. **Verify the ingest URL**: The `OPENSTATUS_INGEST_URL` must point to the private-location service's public endpoint (port 8081 by default), not the main server.

2. **Check network access**: The remote checker must be able to reach your private-location endpoint over HTTPS.

   ```sh
   # From the checker machine
   curl -v https://your-instance.com:8081/health
   ```

3. **Verify the token**: The `OPENSTATUS_KEY` must match the token generated in the dashboard under Private Locations.

4. **Check private-location logs**:

   ```sh
   docker compose logs private-location
   ```

### Port Conflicts

If services fail to bind their ports, another process is using them. Either stop the conflicting process or set port overrides in `.env` (copy from `.env.example`):

```sh
LIBSQL_HTTP_PORT=18080
DASHBOARD_PORT=13002
STATUS_PAGE_PORT=13003
```

### Complete Reset

To start completely fresh (removes all data):

```sh
docker compose down -v
docker compose up -d --build
```

The `-v` flag removes all named volumes, wiping the database, analytics, and uploads.
