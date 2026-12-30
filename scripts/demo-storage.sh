#!/usr/bin/env bash
# Only for the isolated demo project. Never print key material.
set -euo pipefail
umask 077
node -e "require('./scripts/fixture.cjs').verifyServices()"
export COMPOSE_PROJECT_NAME=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env)
unset COMPOSE_FILE
garage() { docker compose exec -T garage /garage "$@" | sed -E $'s/\\x1B\\[[0-9;]*[[:alpha:]]//g'; }
status=$(garage status)
if grep -q 'NO ROLE ASSIGNED' <<<"$status"; then
  node_id=$(awk '/^[0-9a-f]{16}/{print $1;exit}' <<<"$status")
  garage layout assign -z demo --capacity 2GB "$node_id"
  garage layout apply --version 1
fi
if grep -qx 'S3_ACCESS_KEY=change-me' .env; then
  key=$(garage key create demo)
  access=$(awk -F': *' '/^Key ID:/{print $2}' <<<"$key")
  secret=$(awk -F': *' '/^Secret key:/{print $2}' <<<"$key")
  [[ "$access" =~ ^GK[0-9a-fA-F]{24}$ && -n "$secret" ]]
  export access secret
  node - <<'JS'
const fs = require('node:fs')
for (const file of ['.env','apps/backend/.env']) {
  const source=fs.readFileSync(file,'utf8')
  fs.writeFileSync(file,source.replace('S3_ACCESS_KEY=change-me','S3_ACCESS_KEY='+process.env.access)
    .replace('S3_SECRET_KEY=change-me','S3_SECRET_KEY='+process.env.secret))
}
JS
fi
access=$(sed -n 's/^S3_ACCESS_KEY=//p' .env)
for bucket in tca-card tca-profile; do
  garage bucket info "$bucket" >/dev/null 2>&1 || garage bucket create "$bucket"
  garage bucket allow --read --write "$bucket" --key "$access" >/dev/null
done
