#!/usr/bin/env bash
# Testa schema.sql + RLS num PostgreSQL local. Uso: bash tests/db/run.sh
set -euo pipefail
cd "$(dirname "$0")"
DB=manaus_test
P="su postgres -c"
$P "dropdb --if-exists $DB" >/dev/null
$P "createdb $DB"
run() { su postgres -c "psql -v ON_ERROR_STOP=1 -q -d $DB -f $(pwd)/$1" ; }
run supabase_stub.sql
run ../../supabase/schema.sql
echo "== schema aplicado; reaplicando (idempotência) =="
run ../../supabase/schema.sql
echo "== rodando testes de RLS =="
run rls_tests.sql
echo "== rodando testes da rede social =="
run social_tests.sql
echo "== rodando testes de indicações =="
run referral_tests.sql
echo "== rodando testes de interação =="
run interact_tests.sql
echo "== rodando testes de enquetes =="
run polls_tests.sql
echo "== rodando testes dos extras do admin =="
run extras_tests.sql
