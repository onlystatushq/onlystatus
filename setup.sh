#!/bin/sh
set -e

if [ -f .env.docker ]; then
    echo ".env.docker already exists, skipping setup"
    exit 0
fi

cp .env.docker.example .env.docker

AUTH=$(openssl rand -base64 32 | tr -d '\n')
TOTP=$(openssl rand -hex 32)
CRON=$(openssl rand -base64 32 | tr -d '\n')

sed -i "s|^AUTH_SECRET=$|AUTH_SECRET=$AUTH|" .env.docker
sed -i "s|^TOTP_ENCRYPTION_KEY=$|TOTP_ENCRYPTION_KEY=$TOTP|" .env.docker
sed -i "s|^CRON_SECRET=change-me-to-a-random-string$|CRON_SECRET=$CRON|" .env.docker

# The status page signs viewer sessions with its own secret, so it never has
# to share AUTH_SECRET with the dashboard.
STATUS_PAGE_AUTH=$(openssl rand -base64 32 | tr -d '\n')
if ! grep -q '^STATUS_PAGE_AUTH_SECRET=' .env.docker; then
    printf '\n# Status page viewer sessions (separate from the dashboard secret)\nSTATUS_PAGE_AUTH_SECRET=%s\n' "$STATUS_PAGE_AUTH" >> .env.docker
fi

# docker-compose.prod.yml gives the status page its own env file instead of
# .env.docker
if [ ! -f .env.status-page ]; then
    STATUS_PAGE_DOMAIN_VALUE=$(grep '^STATUS_PAGE_DOMAIN=' .env.docker | head -n 1 | cut -d= -f2-)
    {
        echo "# Settings for the status page container (docker-compose.prod.yml)"
        echo "STATUS_PAGE_AUTH_SECRET=$STATUS_PAGE_AUTH"
        echo "STATUS_PAGE_DOMAIN=${STATUS_PAGE_DOMAIN_VALUE:-localhost}"
    } > .env.status-page
    chmod 600 .env.status-page
fi

mkdir -p data

echo "Created .env.docker and .env.status-page with generated secrets"
