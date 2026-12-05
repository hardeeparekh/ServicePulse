#!/usr/bin/env bash
# Apply the schema to a throwaway Postgres container and run the smoke test.
# Usage: ./supabase/local/check_schema.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

NAME=sp-schema-test
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=pg -e POSTGRES_DB=sp postgres:16-alpine >/dev/null
trap 'docker rm -f "$NAME" >/dev/null' EXIT

for _ in $(seq 1 30); do
  if docker exec "$NAME" pg_isready -U postgres -d sp >/dev/null 2>&1; then break; fi
  sleep 1
done

echo "== auth stub"
docker exec -i "$NAME" psql -q -v ON_ERROR_STOP=1 -U postgres -d sp < supabase/local/0000_auth_stub.sql
echo "== schema"
docker exec -i "$NAME" psql -q -v ON_ERROR_STOP=1 -U postgres -d sp < supabase/migrations/0001_init.sql
echo "== smoke test (one ERROR line expected: the wrong-price insert)"
docker exec -i "$NAME" psql -U postgres -d sp < supabase/local/smoke_test.sql
