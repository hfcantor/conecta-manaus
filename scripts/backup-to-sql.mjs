#!/usr/bin/env node
// Converte um backup do Planalto Conecta (planalto-AAAA-MM-DD-....json.gz) em comandos SQL
// para restaurar os dados pelo SQL Editor do Supabase.
//
// Uso:  node scripts/backup-to-sql.mjs planalto-2026-11-29-....json.gz > restaurar.sql
//       node scripts/backup-to-sql.mjs backup.json.gz --tabelas workers,reviews > parcial.sql
//
// O SQL gerado usa "on conflict do nothing": só devolve o que estiver faltando, sem apagar nada.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const file = process.argv[2];
if (!file) { console.error('Informe o arquivo do backup.'); process.exit(1); }
const only = (process.argv.find((a) => a.startsWith('--tabelas=')) || '').split('=')[1]?.split(',')
  ?? (process.argv.includes('--tabelas') ? process.argv[process.argv.indexOf('--tabelas') + 1].split(',') : null);
const buf = readFileSync(file);
const data = JSON.parse((file.endsWith('.gz') ? gunzipSync(buf) : buf).toString('utf8'));

// ordem que respeita as ligações entre tabelas
const ORDER = ['categories', 'professions', 'admins', 'workers', 'worker_photos', 'reports', 'events', 'profiles', 'reviews', 'posts',
  'post_likes', 'post_comments', 'follows', 'conversations', 'messages', 'notifications', 'web_push_subscriptions', 'vip_plans',
  'vip_payments', 'terms_acceptance', 'banned_users', 'user_blocks', 'content_reports', 'audit_log', 'security_events'];
const IDENTITY = new Set(['events', 'notifications', 'audit_log', 'security_events']);   // id gerado pelo banco

const lit = (v) => {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `array[${v.map(lit).join(',')}]::text[]`;
  if (typeof v === 'object') return `'${JSON.stringify(v).replaceAll("'", "''")}'::jsonb`;
  return `'${String(v).replaceAll("'", "''")}'`;
};

console.log(`-- Restauração do backup gerado em ${data.gerado_em}`);
console.log('-- ATENÇÃO: as contas (login) precisam existir no Supabase Auth com os mesmos IDs.');
console.log('begin;');
for (const t of ORDER) {
  if (only && !only.includes(t)) continue;
  const rows = data[t] || [];
  if (!rows.length) continue;
  console.log(`\n-- ${t} (${rows.length})`);
  for (const r of rows) {
    const cols = Object.keys(r).filter((c) => !(IDENTITY.has(t) && c === 'id'));
    console.log(`insert into public.${t} (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map((c) => lit(r[c])).join(', ')}) on conflict do nothing;`);
  }
}
console.log('\ncommit;');
