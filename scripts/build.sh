#!/usr/bin/env bash
# Monta as duas pastas para publicar:
#   dist/site  -> site público (conecta-manaus.netlify.app)
#   dist/admin -> app administrativo (conecta-manaus-admin.netlify.app)
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist/site dist/admin
cp -r index.html baixar.html downloads privacidade.html termos.html excluir-conta.html manifest.webmanifest robots.txt sitemap.xml sw.js _headers css fonts icons js dist/site/
cp -r netlify dist/site/
[ -d .well-known ] && cp -r .well-known dist/site/ || true
cp -r css fonts js dist/admin/
cp -r admin/* dist/admin/
(cd dist/site && zip -qr ../site.zip .) && (cd dist/admin && zip -qr ../admin.zip .)
echo "ok: dist/site.zip e dist/admin.zip"
