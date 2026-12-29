#!/usr/bin/env bash
# Run only with explicit authorization on a synthetic STAGING fixture.
# This temporarily installs both candidate functions and creates synthetic
# records inside a single transaction; the transaction always ends in rollback.
# Avoid running during business activity: DDL and transitions may take locks.
set -euo pipefail
: "${STAGING_DATABASE_URL:?Set the STAGING PostgreSQL URL privately}"
: "${QA_COMPANY:?Provide existing dedicated synthetic QA company UUID}"
: "${QA_ACTOR:?Provide synthetic QA actor UUID with create/edit/approve}"
: "${QA_READONLY_ACTOR:?Provide synthetic QA member UUID without these permissions}"
: "${QA_LIST:?Provide synthetic QA company price list UUID}"
: "${QA_ITEM:?Provide active synthetic item in that list UUID}"
[[ "${QA_CONFIRM:-}" == "SYNTHETIC_STAGING_ROLLBACK" ]] || { echo "Explicit synthetic staging confirmation required" >&2; exit 2; }
[[ "$STAGING_DATABASE_URL" == *tihjnbfdjnjobxxecuaz* && "$STAGING_DATABASE_URL" != *xnikjfmgkhxfzhpgwdyl* ]] || { echo "Expected STAGING project ref; refused" >&2; exit 2; }
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
{
  echo '\set ON_ERROR_STOP on'
  echo 'begin;'
  echo "set local lock_timeout='5s';"
  echo "set local statement_timeout='60s';"
  echo "select set_config('qa.company', :'qa_company',true) qa_company_config,set_config('qa.actor', :'qa_actor',true) qa_actor_config,set_config('qa.readonly_actor', :'qa_readonly_actor',true) qa_readonly_config,set_config('qa.list', :'qa_list',true) qa_list_config,set_config('qa.item', :'qa_item',true) qa_item_config \\gset"
  # Remove only the migrations' outer transaction wrappers; PL/pgSQL bodies
  # use BEGIN without a semicolon. Preserve their actual SQL and grants.
  sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/Id' "$root/supabase/migrations/20261229040000_manual_budget_lines.sql"
  sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/Id' "$root/supabase/migrations/20261229041000_budget_conversion_with_links.sql"
  cat "$root/qa-fixtures/manual-budget-staging-rollback.sql"
  echo 'rollback;'
} > "$tmp"
# No credentials or UUIDs are printed by the wrapper; psql exits and rolls back
# on any error. No production or live-data fixture is created.
PGDATABASE="$STAGING_DATABASE_URL" psql -X -v ON_ERROR_STOP=1 -v qa_company="$QA_COMPANY" -v qa_actor="$QA_ACTOR" -v qa_readonly_actor="$QA_READONLY_ACTOR" -v qa_list="$QA_LIST" -v qa_item="$QA_ITEM" -f "$tmp"
