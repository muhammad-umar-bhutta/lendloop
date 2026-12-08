#!/usr/bin/env sh
# Imports the three LendLoop workflows into the running n8n container and
# activates them. Run from the repo root after `docker compose up -d`.
set -eu

docker compose exec -T n8n n8n import:workflow --separate --input=/workflows

# Error handler first: the other two reference it by id.
for id in llErrorHandler01 llLoanNotify0001 llOverdueDaily01; do
  docker compose exec -T n8n n8n publish:workflow --id="$id" 2>/dev/null \
    || docker compose exec -T n8n n8n update:workflow --id="$id" --active=true
done

# Activation from the CLI takes effect on the next start.
docker compose restart n8n
echo "Imported and activated. Webhook: http://localhost:5678/webhook/lendloop-loan-events"
