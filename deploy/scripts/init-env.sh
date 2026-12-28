#!/bin/sh
# Writes deploy/.env with random secrets. Refuses to overwrite an existing file.
set -eu

dir=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
target="$dir/.env"

if [ -e "$target" ] || [ -L "$target" ]; then
  echo "init-env: $target already exists, leaving it untouched" >&2
  exit 1
fi

url="${1:-http://localhost:8080}"
case "$url" in
  *[[:space:]]*|*'@'*|*'?'*|*'#'*|*'$'*|*\\*|*'"'*|*"'"*|*:///*) valid=no ;;
  http://?*|https://?*) valid=yes ;;
  *) valid=no ;;
esac
if [ "$valid" != yes ]; then
  echo "init-env: expected an HTTP(S) base URL without credentials, query or fragment" >&2
  exit 1
fi

umask 077
password=$(openssl rand -hex 24)
secret=$(openssl rand -hex 32)
tmp=$(mktemp "$dir/.env.XXXXXXXX")
trap 'rm -f "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
{
  printf 'POSTGRES_PASSWORD=%s\n' "$password"
  printf 'FORKCAST_SECRET_KEY=%s\n' "$secret"
  printf 'FORKCAST_PUBLIC_URL=%s\n' "$url"
  echo "FORKCAST_AI_PROVIDER=off"
  echo "FORKCAST_ASR_PROVIDER=off"
  echo "# See docs/ai.md for provider and key configuration."
} > "$tmp"
# Linking a complete file fails if another invocation created the target first.
ln "$tmp" "$target"
echo "init-env: created $target with AI and speech disabled"
