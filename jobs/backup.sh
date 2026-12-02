#!/usr/bin/env bash
# Nightly encrypted backup (05-ops § Nightly job, D14).
#
# pg_dump runs from a postgres:<major> image so the client always matches the
# Supabase server. The custom-format dump is encrypted to the offline public
# key and the plaintext is removed; only the .age file is uploaded.
#
# Env: DIRECT_URL, BACKUP_AGE_PUBLIC_KEY. Optional: PG_MAJOR (default 17),
# OUT_DIR (default .), TMPDIR.
set -euo pipefail

: "${DIRECT_URL:?DIRECT_URL is required}"
: "${BACKUP_AGE_PUBLIC_KEY:?BACKUP_AGE_PUBLIC_KEY is required}"

PG_MAJOR="${PG_MAJOR:-17}"
OUT_DIR="${OUT_DIR:-.}"
command -v docker >/dev/null 2>&1 || { echo "backup: docker is required" >&2; exit 1; }
command -v age >/dev/null 2>&1 || { echo "backup: age is required" >&2; exit 1; }

# The artifact is named for the gurukula's day, not the UTC day (cron 02:00 IST).
stamp="$(TZ=Asia/Kolkata date +%F)"
workdir="$(mktemp -d)"
plain="$workdir/backup-$stamp.dump"
encrypted="$OUT_DIR/backup-$stamp.dump.age"
partial="$encrypted.partial"
trap 'rm -rf "$workdir" "$partial"' EXIT
mkdir -p "$OUT_DIR"

# DIRECT_URL is passed by name, so the connection string never appears in the
# host's process list. The image's default user is postgres. The host alias
# lets a local drill reach a Postgres published on the host; it is harmless
# when DIRECT_URL points at Supabase.
docker run --rm --add-host=host.docker.internal:host-gateway \
  --env DIRECT_URL "postgres:$PG_MAJOR" \
  sh -c 'pg_dump --format=custom --no-owner --no-privileges --dbname "$DIRECT_URL"' \
  > "$plain"

[ -s "$plain" ] || { echo "backup: pg_dump produced an empty file" >&2; exit 1; }

# Write to a partial name and move it into place only after a complete,
# non-empty encryption, so an interrupted run never looks like a good backup.
age -r "$BACKUP_AGE_PUBLIC_KEY" -o "$partial" "$plain"
[ -s "$partial" ] || { echo "backup: encryption produced an empty file" >&2; exit 1; }
mv "$partial" "$encrypted"

bytes="$(wc -c < "$encrypted" | tr -d ' ')"
echo "backup: wrote $(basename "$encrypted") ($bytes bytes)"