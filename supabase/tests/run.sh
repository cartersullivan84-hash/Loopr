#!/usr/bin/env bash
# Runs the schema, seed and tests against a local Postgres database.
# Usage: DB_URL=postgres://postgres@localhost:5432/loopr_test supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
P="psql ${DB_URL:?set DB_URL} -v ON_ERROR_STOP=1 -q"
$P -f tests/stub_auth.sql
$P -f migrations/20261219000000_init.sql
$P -f migrations/20261219000100_golfer_app.sql
$P -f migrations/20261219000200_live_round.sql
$P -f migrations/20261219000300_forecaddie.sql
$P -f migrations/20261219000400_solo_forecaddie.sql
$P -f migrations/20261220000000_tee_time_pricing.sql
$P -f migrations/20261220000100_grants.sql
$P -f migrations/20261220000200_caddie_side.sql
$P -f migrations/20261220000400_pick_caddie.sql
$P -f migrations/20261220000500_caddie_online.sql
$P -f migrations/20261220000600_auto_approve.sql
$P -f migrations/20261220000700_decline_any.sql
$P -f migrations/20261220000800_payments.sql
$P -f migrations/20261220000900_pay_on_accept.sql
$P -f seed.sql
$P -f tests/pricing_test.sql
$P -f tests/flow_test.sql
