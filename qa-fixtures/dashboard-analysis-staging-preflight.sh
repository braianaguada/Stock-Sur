#!/usr/bin/env bash
set -euo pipefail
# Never run against production. No optional real IDs. Always rollback all DDL/data.
: "${STAGING_DATABASE_URL:?Supply verified staging database connection}"
if [ "${CONFIRM_STAGING_ONLY:-}" != "yes" ]; then echo "Confirm staging only using CONFIRM_STAGING_ONLY=yes" >&2; exit 1; fi
cd "$(dirname "$0")/.."
migration=supabase/migrations/20261229060000_dashboard_analysis_v3.sql
# Exact migration body and synthetic fixture share one transaction.
# ON_ERROR_STOP exits and rolls back on error; no migration ledger writes.
{
  printf 'BEGIN;\n'
  sed '/^begin;$/d; /^commit;$/d' "$migration"
  cat qa-fixtures/dashboard-analysis-staging-preflight.sql
  printf '\nROLLBACK;\n'
} | psql "$STAGING_DATABASE_URL" -X -q -v ON_ERROR_STOP=1
