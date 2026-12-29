#!/bin/sh
# Usage: ./scripts/backup.sh            -> writes ./backups/flowsuite-<date>.archive.gz
#        KEEP=14 ./scripts/backup.sh    -> also deletes dumps older than the newest 14
set -e
cd "$(dirname "$0")/.."
docker compose --profile backup run --rm backup
KEEP="${KEEP:-14}"
ls -1t backups/flowsuite-*.archive.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f
echo "Keeping the newest $KEEP backups."
