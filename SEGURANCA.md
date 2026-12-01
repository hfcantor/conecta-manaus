# Segurança do Conecta Manaus

Resumo do que protege o site, o app administrativo e os dados — e o que fazer em emergências.

## 1. Banco de dados (Supabase)
- **RLS ligado em todas as tabelas.** Cada pessoa só lê e altera o que é dela; o público só enxerga as *views* públicas (perfis aprovados, publicações, avaliações), que nunca mostram e-mail, IDs de login ou dados internos.
- **Nada aberto por padrão:** tabelas e funções novas nascem fechadas para visitantes e usuários (`alter default privileges`). Ninguém pode usar `TRUNCATE` (que ignoraria o RLS).
- **Campos protegidos por gatilhos no banco:** ninguém consegue se aprovar, se destacar, se dar VIP, trocar o dono de um cadastro, avaliar a si mesmo ou responder avaliação de outro — mesmo mexendo no navegador.
- **Mensagens:** só os dois participantes de uma conversa leem ou escrevem nela (testado: terceiros não veem a conversa, nem as mensagens, nem pelo tempo real).
- **Testes automáticos:** `npm run test:db` roda centenas de verificações de ataque (tentar ler dados de outros, se promover, forjar pagamento etc.).

## 2. Administrador
- **Autorização só no banco:** ser admin = estar na tabela `admins` (que ninguém altera pelo app). Toda função e regra de admin confere isso no banco; o app só esconde botões.
- **Verificação em 2 etapas por e-mail (recomendada):** ligue em *App ADM → Segurança → Ativar por e-mail*. A cada login chega um código de 6 números no e-mail da conta do admin (vale 10 minutos; mesmas regras de tentativas e limites abaixo). Envio pelo Resend (função `adm-email`, secret `RESEND_API_KEY`; a conta do Resend precisa ser criada com o **mesmo e-mail do admin**, porque sem domínio próprio o Resend só envia para o dono da conta).
- **Verificação em 2 etapas pelo WhatsApp:** ligue em *App ADM → Segurança → Ativar pelo WhatsApp*. A cada login chega um código de 6 números no seu WhatsApp (vale 5 minutos, 5 tentativas, no máximo 5 códigos por hora). O código é gerado e conferido no servidor e guardado só como hash; sem ele, a senha sozinha **não** dá acesso de admin (o banco confere a sessão verificada, válida por 12 h). Alternativa: app autenticador (TOTP).
- **Configuração do WhatsApp (Meta):** secrets `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` e, se o nome for outro, `WHATSAPP_TEMPLATE` (padrão `codigo_manaus`, categoria *Autenticação*, idioma *Português (BR)*, botão *Copiar código*). Função: `supabase/functions/adm-whatsapp`.
- **App separado** em outro endereço, que não aparece em buscadores (`noindex`).

### Recuperação de acesso (perdeu o celular / o WhatsApp não chega)
1. Supabase → **SQL Editor**: `update public.admins set mfa_required = false;`
2. Se usava app autenticador: **Authentication → Users** → seu usuário → **Remover fatores MFA**.
3. Entre no app ADM só com a senha e **ative de novo** a verificação em 2 etapas (pode cadastrar outro número).

## 3. Pagamentos (VIP)
- O navegador **não consegue** ativar VIP: a tabela de pagamentos e o campo `vip_until` são gravados só pelo servidor.
- O aviso do Mercado Pago **não é confiado**: o servidor consulta o pagamento direto na API do Mercado Pago com o token secreto e confere situação (aprovado), moeda (BRL), valor (≥ preço do plano) e se o pagamento já foi usado.
- **Estorno ou contestação** depois de pago: o VIP é retirado automaticamente e fica registrado como evento de segurança.
- Opcional: no painel do Mercado Pago (Webhooks), copie a *assinatura secreta* e crie o secret `MP_WEBHOOK_SECRET` no Supabase — a partir daí avisos sem assinatura válida são recusados.

## 4. Monitoramento
- **Registro de ações administrativas (auditoria):** aprovações, rejeições, destaques, VIP, suspensões, moderação, mudanças de planos/categorias/admins, pagamentos e acessos ao app ADM — com data, quem e IP. **Ninguém apaga ou altera pelo app.**
- **Tentativas suspeitas:** uso de função de admin sem permissão, tentativa de se aprovar/destacar/dar VIP, estornos. O admin recebe aviso no celular (no máximo 1 por hora).
- Veja tudo em *App ADM → Segurança*. Logs técnicos completos (logins, erros): Supabase → **Logs**.

## 5. Sites (Netlify)
Cabeçalhos em `_headers` (site) e `admin/_headers` (app ADM): **HSTS** (só HTTPS por 2 anos), **CSP** restrita (scripts só do próprio site, conexões só com o Supabase do projeto, sem iframes), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`. O app ADM também envia `noindex` e `no-store`.
As funções do servidor só aceitam chamadas do navegador vindas dos endereços oficiais (CORS).

## 6. Backups e recuperação
- **Backup automático todo dia às 3h** (horário de Brasília) de todos os dados, compactado, em um armazenamento **privado** (bucket `backups`) — 30 dias guardados. Só administradores baixam (*App ADM → Segurança → Backups*). Dá para fazer um backup na hora pelo mesmo lugar.
- Não entram no backup: senhas (ficam no Supabase Auth) e os arquivos de fotos (ficam no Storage).
- **Código:** todo o código está no GitHub.

### Como restaurar dados
1. Baixe o backup desejado no app ADM.
2. No computador (com Node.js): `node scripts/backup-to-sql.mjs planalto-AAAA-MM-DD-....json.gz > restaurar.sql`
   (para só algumas tabelas: `--tabelas workers,reviews`).
3. Supabase → **SQL Editor** → cole o conteúdo de `restaurar.sql` → **Run**. Ele só recoloca o que estiver faltando (não apaga nada).
4. Para desastre completo (projeto perdido): crie um projeto novo, rode `supabase/schema.sql`, recrie as contas, restaure o backup e publique as funções de `supabase/functions/`.

> Recomendação: com mais usuários, vale o plano **Pro** do Supabase, que tem backups diários próprios e *Point-in-Time Recovery* (voltar o banco para qualquer minuto).

## 7. Configurações para conferir no painel do Supabase (1 vez)
- **Authentication → Providers → Email:** "Confirm email" ligado; senha mínima **8** caracteres.
- **Authentication → Attack Protection:** ligar **CAPTCHA** (hCaptcha/Turnstile) e, se disponível no seu plano, **Leaked password protection**.
- **Authentication → Rate Limits:** manter limites de envio de e-mail e de login.
- **Authentication → Multi-Factor:** TOTP habilitado (padrão).
- **Nunca** coloque a chave `service_role`/`secret` no site — o app se recusa a abrir se detectar.
