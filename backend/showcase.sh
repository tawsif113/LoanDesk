#!/bin/bash
set -euo pipefail

# Private, disposable execution store. The public app never reads the local Compose DB.
export PGDATA
PGDATA=$(mktemp -d /tmp/loandesk.XXXXXXXX)
export DB_USER=loandesk DB_URL=jdbc:postgresql://127.0.0.1:55432/postgres
initdb -D "$PGDATA" -U "$DB_USER" --auth=trust -E UTF8 --locale=C --no-sync >/dev/null
pg_ctl -D "$PGDATA" -l "$PGDATA/server.log" -o "-p 55432 -h 127.0.0.1 -k '' -c shared_buffers=24MB -c max_connections=15" -w start

exec /opt/java/openjdk/bin/java -Xmx512m -XX:TieredStopAtLevel=1 -XX:ActiveProcessorCount=2 \
  -jar app.jar --spring.profiles.active=showcase
