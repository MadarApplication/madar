#!/usr/bin/env bash
# Deploys the preview, and only the preview. Addresses come from the environment, because the
# repository is public. Secrets are set once by hand with `wrangler secret put ... --env preview`.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${CLOUDFLARE_ACCOUNT_ID:?the account of this project, so that no other login is used by mistake}"
: "${PREVIEW_SUPABASE_URL:?the URL of the preview Supabase project}"
: "${PREVIEW_PUBLIC_URL:?https://madar-web-preview.<subdomain>.workers.dev}"
: "${PREVIEW_STAFF_URL:?https://madar-staff-preview.<subdomain>.workers.dev}"

staff_host="${PREVIEW_STAFF_URL#https://}"
addresses=(--var "PUBLIC_BASE_URL:$PREVIEW_PUBLIC_URL" --var "STAFF_BASE_URL:$PREVIEW_STAFF_URL"
  --var "SUPABASE_URL:$PREVIEW_SUPABASE_URL")

(
  cd apps/api
  corepack pnpm exec wrangler deploy --env preview "${addresses[@]}" "$@"
  corepack pnpm exec wrangler deploy --config wrangler.worker.jsonc --env preview \
    --var "SUPABASE_URL:$PREVIEW_SUPABASE_URL" "$@"
)
(
  cd apps/web
  CLOUDFLARE_ENV=preview corepack pnpm build
  for name in madar-web-preview madar-staff-preview; do
    corepack pnpm exec wrangler deploy --config dist/server/wrangler.json --name "$name" \
      --var APP_ENV:staging --var "PUBLIC_BASE_URL:$PREVIEW_PUBLIC_URL" \
      --var "STAFF_HOSTNAME:${staff_host%/}" "$@"
  done
)
