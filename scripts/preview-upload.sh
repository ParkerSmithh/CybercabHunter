#!/bin/sh
# Uploads the current code as a PREVIEW version (never production traffic):
#   sh scripts/preview-upload.sh <alias>   ->  https://<alias>-cybercabhunter.contactjoeclos.workers.dev
# The preview gets its own data, so it can never change production's:
#   D1  cybercabhunter-news-preview        (not cybercabhunter-db)
#   R2  cybercabhunter-news-thumbs-preview (not cybercabhunter-news-thumbs)
#   R2  cybercabhunter-evidence-preview    (not cybercabhunter-evidence)
#   KV  PREVIEW_SESSIONS 4d7fccb4…         (not TESLA_SESSIONS; sign-ins don't carry over)
# Preview versions don't run the cron schedule. The temporary config is deleted.
set -e
ALIAS="${1:?usage: sh scripts/preview-upload.sh <alias>}"
cd "$(dirname "$0")/.."
sed -e 's/"cybercabhunter-db"/"cybercabhunter-news-preview"/' \
    -e 's/e8575cff-6962-4c1a-ad49-2ba04d357aa7/902952f6-772a-459d-9320-4ba6bb9148eb/' \
    -e 's/"cybercabhunter-news-thumbs"/"cybercabhunter-news-thumbs-preview"/' \
    -e 's/"cybercabhunter-evidence"/"cybercabhunter-evidence-preview"/' \
    -e 's/bb0b0085795043b09645a4a61931c375/4d7fccb4f10d4c66bc38d9216218e994/' \
    wrangler.jsonc > wrangler.preview.jsonc
trap 'rm -f wrangler.preview.jsonc' EXIT
# Refuse to upload if any production binding survived the swap.
if grep -qE 'e8575cff-6962|"cybercabhunter-news-thumbs"|"cybercabhunter-evidence"|bb0b0085795043b0' wrangler.preview.jsonc; then
  echo "preview config still points at production; not uploading" >&2; exit 1
fi
npx wrangler versions upload -c wrangler.preview.jsonc --preview-alias "$ALIAS"
