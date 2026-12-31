#!/usr/bin/env bash
# Stage a minimal source tree for railway up --path-as-root.
set -eu -o pipefail
cd "$(git rev-parse --show-toplevel)"
if [[ $# -ne 2 || ( $1 != backend && $1 != frontend ) || -z $2 ]]; then
  echo 'Specify backend or frontend and a destination directory that does not exist' >&2
  exit 2
fi
app=$1
dest=$2
mkdir -- "$dest"
git ls-files -z --cached -- package.json package-lock.json apps/backend/package.json apps/frontend/package.json "apps/$app" |
  tar -cf - --exclude='*/.env*' --exclude='*/seed-data/*' --exclude='*/seed-assets/*' --exclude='*/test/*' --null -T - |
  tar -xf - -C "$dest"
cp "apps/$app/Dockerfile.railway" "$dest/Dockerfile"
