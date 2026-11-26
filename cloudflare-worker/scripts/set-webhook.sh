#!/usr/bin/env bash
set -euo pipefail

# Register (or delete) the Telegram webhook for your deployed Cloudflare Worker.
# Usage:
#   BOT_TOKEN=... WORKER_URL=https://tg-markdown-bot.<subdomain>.workers.dev [WEBHOOK_SECRET=...] ./scripts/set-webhook.sh
#   BOT_TOKEN=... ./scripts/set-webhook.sh --delete

if [[ -z "${BOT_TOKEN:-}" ]]; then
  echo "Error: BOT_TOKEN environment variable is required." >&2
  exit 1
fi

if [[ "${1:-}" == "--delete" ]]; then
  echo "Deleting Telegram webhook..."
  curl -sS -X POST "https://api.telegram.org/bot${BOT_TOKEN}/deleteWebhook" \
    -H "Content-Type: application/json" \
    -d '{"drop_pending_updates": true}'
  echo ""
  exit 0
fi

if [[ -z "${WORKER_URL:-}" ]]; then
  echo "Error: WORKER_URL environment variable is required (e.g. https://tg-markdown-bot.<you>.workers.dev)." >&2
  exit 1
fi

PAYLOAD=$(cat <<EOF
{
  "url": "${WORKER_URL}",
  "allowed_updates": ["message", "channel_post", "callback_query", "inline_query"]$(if [[ -n "${WEBHOOK_SECRET:-}" ]]; then printf ',\n  "secret_token": "%s"' "${WEBHOOK_SECRET}"; fi)
}
EOF
)

echo "Setting Telegram webhook to ${WORKER_URL}..."
curl -sS -X POST "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
  -H "Content-Type: application/json" \
  -d "${PAYLOAD}"
echo ""
