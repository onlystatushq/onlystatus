# Changelog

Changes from the upstream [OpenStatus](https://github.com/openstatusHQ/openstatus) project.

## Authentication

- Replaced magic-link authentication (required Resend API) with credentials-based login
- Added TOTP two-factor authentication with encrypted secrets and recovery codes
- Added WebAuthn/FIDO2 passkey support for passwordless login
- Added security settings page for managing 2FA and passkeys
- Removed Resend dependency entirely

## Cloud Service Removal

| Before (OpenStatus) | After (OnlyStatus) |
|----------------------|---------------------|
| Vercel Blob (file uploads) | Local filesystem with content-hashed storage |
| GCP Cloud Tasks (job dispatch) | Direct HTTP to local services |
| Resend (email) | SMTP via nodemailer |
| Stripe (billing) | Removed, all features unlocked |
| Fly.io regions | Local checker + private locations |
| OpenPanel/Plausible analytics | Removed |
| Sentry error tracking | Removed |

## Plan and Feature Gating

- Removed all plan-based feature restrictions
- All workspaces default to full access (unlimited monitors, all periodicities, private locations, custom domains)
- Removed Stripe billing integration

## Docker Self-Hosting

- Single `docker-compose.yaml` runs the entire stack with no external dependencies
- Automated database migrations via drizzle-orm
- Tinybird analytics runs locally (no cloud account needed)
- Setup script (`setup.sh`) generates secrets automatically
- Port overrides via `.env` for conflict resolution
- Production overlay (`docker-compose.prod.yml`) for resource limits and log rotation
- Development overlay (`docker-compose.dev.yml`) with hot reload

## Status Page Hardening

- Status page data is bound to the request: a hostname that selects a page (subdomain or custom domain) only serves that page, in HTML and in the API
- Password and email-domain restrictions are enforced by the status page API, not only by the HTML routes
- The status-page app only mounts the status page API; dashboard routers and `/api/trpc/lambda` are no longer served there, and the dashboard no longer serves the status page API
- New `STATUS_PAGE_ALLOWED_PAGES` (serve only listed pages from an instance) and `STATUS_PAGE_PATH_ROUTING=false` (no path routing on the base domain), both opt-in
- Status page auth stands alone: own `STATUS_PAGE_AUTH_SECRET` and optional `STATUS_PAGE_AUTH_URL`, session lookup only for email-domain pages (public and password pages set no auth cookies)
- Public status page payloads no longer include monitor configuration (target URL, request settings, assertions) or workspace ids
- Image optimizer disabled in dashboard and status page, `X-Powered-By` header removed, Next.js updated to 16.4.6
- `docker-compose.prod.yml`: status page runs on its own network with a read-only root filesystem and its own env file
- Images carry the build commit (`--build-arg GIT_SHA`, `org.opencontainers.image.revision`)
- New deployment guide section "Exposing a Status Page to the Internet"

**Breaking / behaviour changes**

- `docker-compose.prod.yml`: needs Docker Compose 2.24+; the status page no longer loads `.env.docker`; put `STATUS_PAGE_DOMAIN`, `STATUS_PAGE_AUTH_SECRET` and `SMTP_*` (email-domain pages only) into `.env.status-page` before upgrading
- Status page health checks request `/api/env` instead of `/`
- The status page ignores `NEXTAUTH_URL` / `AUTH_URL`; use `STATUS_PAGE_AUTH_URL` if sign-in links need a fixed origin
- See "Upgrade notes: status page hardening" in `docs/DEPLOYMENT.md`

**Password pages and sign-in (v0.2.1)**

- The access cookie of a password protected page holds a token derived from the password instead of the password, is set by the server and is not readable by scripts. Visitors enter the password once more after the upgrade
- Wrong passwords are limited to 10 per client and page in 10 minutes, and a request can carry at most one password check (API batches are capped at 20 calls). The client is the address the reverse proxy reports (`X-Real-IP`, otherwise the last `X-Forwarded-For` entry); without a proxy all visitors share one counter with a limit of 100
- A `?pw=` link is answered with the cookie and a redirect to the address without the password; feed URLs with the correct password are served as before
- `statusPage.verifyPasswordQuery` is removed: a password is never sent as a query to the API
- After an email-domain sign-in, visitors are only redirected within the status page origin
- Public payloads no longer include who acknowledged or resolved an incident, incident screenshots or the workspace id of an incident
- Subscription verify links expire as stored, and the verify call only returns the email address
- Headers: basic `Content-Security-Policy` (`object-src`, `base-uri`, `form-action`, `frame-ancestors`); HSTS without `includeSubDomains` and `preload`, which do not belong on custom domains
- Redirects of the status page middleware are sent with `Cache-Control: no-store`

## Private Locations

- Private checker published to Docker Hub (`ghcr.io/onlystatushq/onlystatus-checker`)
- Lightweight Go binary, pull-based architecture (no inbound ports needed)
- Dashboard UI for creating locations and managing tokens

## Status Page Routing

- Configurable status page URLs via `NEXT_PUBLIC_STATUS_PAGE_BASE_URL`
- Path-based routing works out of the box (`pages.example.com/myapp`)
- Optional subdomain routing via `STATUS_PAGE_DOMAIN`
- Custom domain support per status page (configured in dashboard)
- Removed hardcoded `openstatus.dev` domain references

## Branding

- Rebranded from OpenStatus to OnlyStatus
- New marketing site at onlystatus.dev
- Updated all internal references and metadata

## Infrastructure

- Pinned Docker base images (libsql v0.24.33, alpine 3.21) for reproducible builds
- Fixed Next.js 16 + TypeScript 5.9 build compatibility (fetch type cast)
- Added `drizzle-orm` to `serverExternalPackages` for standalone builds
- Fixed status page proxy middleware to not require database lookup on root URL
