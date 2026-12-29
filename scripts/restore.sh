#!/bin/sh
# Usage: ./scripts/restore.sh backups/flowsuite-20261220-101500.archive.gz
# WARNING: replaces the data in the running "flowsuite" database with the contents of the dump.
set -e
[ -n "$1" ] || { echo "Usage: $0 <backup file>"; exit 1; }
[ -f "$1" ] || { echo "File not found: $1"; exit 1; }
cd "$(dirname "$0")/.."
printf "This will REPLACE the current data. Type 'yes' to continue: "
read -r answer
[ "$answer" = "yes" ] || { echo "Cancelled."; exit 1; }
docker compose exec -T mongo mongorestore --uri="mongodb://localhost:27017" --archive --gzip --drop < "$1"
echo "Restore finished. Restart the API to clear caches: docker compose restart api"
