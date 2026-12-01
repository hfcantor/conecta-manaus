# CONECTA MANAUS
**Quem precisa encontra. Quem trabalha aparece.**

Aplicativo (PWA — funciona no navegador e instala no Android) que conecta trabalhadores e clientes do **Cipoal, São José e Tabocal** (o *Planalto*). O cliente pesquisa sem cadastro e chama o profissional direto no WhatsApp; o trabalhador se cadastra grátis e o administrador aprova.

## O que está pronto (MVP completo)

| Área | O que faz |
|---|---|
| Página inicial | Logo, “Encontre profissionais perto de você!”, busca, seleção de comunidade, 5 categorias/29 profissões com ícones, destaques, recentes, botão “Cadastrar meu serviço”, rodapé |
| Pesquisa | Texto livre (“preciso de um pedreiro”, plural, acento, sinônimos, “barbeiro no Cipoal”) + filtros de categoria, profissão, comunidade (mora **ou** atende) e serviço oferecido. Sem login |
| Perfil | Foto, nome, profissão, comunidades, descrição, serviços, galeria com ampliação, **CHAMAR NO WHATSAPP**, compartilhar, denunciar |
| WhatsApp | Link **individual** `https://wa.me/55DDDNÚMERO` montado do cadastro de cada profissional (validado: DDD real, 9 dígitos, normalizado). Nenhum número fixo |
| Cadastro | “CADASTRE SEU SERVIÇO”: conta (e-mail/senha), foto, nome, categoria, profissão (ou **outra profissão digitada**), onde mora, onde atende, descrição, serviços, WhatsApp, até 12 fotos. Fotos são reduzidas no celular antes do envio |
| Minha conta | Status (aguardando / aprovado / não aprovado + motivo), estatísticas, editar, excluir, recuperar senha |
| Administração | Login protegido; aprovar/rejeitar (com motivo), destacar, editar, excluir, denúncias, categorias e profissões, estatísticas de acessos e cadastros |
| Segurança | RLS em todas as tabelas, triggers anti-fraude, CSP, escape de HTML, recusa de chave secreta no `config.js` |
| PWA | Instalável, abre offline (casca do app), ícones Android |

**Novos cadastros ficam “aguardando aprovação” e só aparecem ao público depois de aprovados.** Trocar nome ou WhatsApp de um perfil aprovado também exige nova aprovação (evita golpe pós-aprovação).

> Não há nenhum profissional de exemplo: o app começa vazio e mostra “seja o primeiro”.

## Novidades da versão 2 — rede social dos trabalhadores

| Área | O que faz |
|---|---|
| Conta de cliente | Qualquer pessoa pode criar conta grátis (e-mail + senha) para seguir, avaliar, comentar e conversar. Buscar e chamar no WhatsApp continuam **sem login**. Na primeira interação o app pergunta "Como você quer ser chamado?" |
| Avaliações | Nota de 1 a 5 + comentário no perfil de cada profissional (1 por pessoa, pode editar). O profissional pode **responder**. Média e total aparecem nos cartões e no perfil |
| Feed | `#/feed`: profissionais aprovados publicam texto + até 4 fotos. Todos veem; quem tem conta curte, comenta e compartilha. Aba "Quem eu sigo" |
| Seguir | Botão **Seguir** no perfil. Quem segue é avisado de cada nova publicação |
| Chat | Botão **Mensagem** no perfil abre uma conversa privada (`#/mensagens`), em tempo real. O profissional **não** vê o telefone do cliente |
| Notificações | Sininho no topo + `#/notificacoes`: avaliação, resposta, curtida, comentário, seguidor, mensagem, aprovação e VIP. **Avisos no celular** (Web Push) que chegam mesmo com o app fechado — a pessoa liga em *Minha conta* ou na página de notificações |
| Área VIP | `#/vip`: o site continua **grátis**; o VIP dá topo nas buscas, selo dourado e vitrine na página inicial. Planos **mensal (R$ 14,90 / 30 dias)** e **anual (R$ 149,00 / 365 dias)**, pagos pelo **Mercado Pago** (Pix, cartão, boleto) com ativação automática. Não é cobrança recorrente: renovando antes de vencer, os dias são somados |
| Admin | Resumo com VIPs ativos e valores recebidos; botão **VIP** em cada profissional para dar/tirar dias (cortesia ou pagamento por fora) |

### Peças no servidor (Supabase)
- `supabase/schema.sql` agora inclui todas as tabelas novas, regras RLS e gatilhos (seção 10). Continua podendo ser rodado de novo sem perder dados.
- **Edge Functions** (`supabase/functions/`):
  - `enviar-push` — envia os avisos no celular. É chamada pelo próprio banco (extensão `pg_net`). As chaves ficam na tabela `private.settings` (`push_url`, `push_secret`, `vapid_public`, `vapid_private`, `vapid_subject`), que ninguém lê pela API. A chave **pública** VAPID também fica em `js/config.js`.
  - `vip-checkout` — cria o pagamento no Mercado Pago (precisa do secret `MP_ACCESS_TOKEN`).
  - `mp-webhook` — recebe o aviso do Mercado Pago, **confere o pagamento na API do Mercado Pago** e ativa o VIP (`vip_mark_paid`). Avisos repetidos não somam dias de novo.
- Preços e dias dos planos: tabela `vip_plans` (o admin pode mudar pelo SQL Editor).

### Configurar o Mercado Pago (uma vez)
1. Em https://www.mercadopago.com.br/developers → **Suas integrações → Criar aplicação** (produto: *Checkout Pro*).
2. Copie o **Access Token de produção** (começa com `APP_USR-`). Para testar antes, use o de **teste**.
3. No Supabase: **Edge Functions → Secrets → Add new secret**: nome `MP_ACCESS_TOKEN`, valor = o token.
4. Pronto: o botão "Quero ser VIP" passa a abrir o pagamento. Sem o token, o app mostra "O pagamento online ainda não foi configurado".

O endereço de aviso (webhook) é enviado automaticamente em cada pagamento (`.../functions/v1/mp-webhook`); não precisa cadastrar no painel do Mercado Pago.

## Estrutura

```
index.html  manifest.webmanifest  sw.js  _headers  vercel.json
css/styles.css                 identidade visual
js/config.js                   << você edita (URL + chave pública do Supabase)
js/app.js                      roteador (#/rotas), estado, PWA
js/api.js  supabase.js         acesso ao banco/auth/storage
js/views/                      home, search, profile, register, account, admin, auth
js/vendor/supabase.js          biblioteca supabase-js (local, sem CDN)
supabase/schema.sql            banco + RLS + storage + dados de referência
tests/                         unit, db (PostgreSQL), e2e (Playwright)
```
Sem etapa de build: são arquivos estáticos. Qualquer hospedagem estática serve.

---

## 1) Configurar o banco de dados (Supabase) — ~10 minutos

1. Crie uma conta grátis em **https://supabase.com** → **New project** (guarde a senha do banco; escolha a região mais próxima, ex.: *South America (São Paulo)*).
2. No menu **SQL Editor → New query**, cole **todo** o conteúdo de `supabase/schema.sql` e clique **Run**. Isso cria tabelas, regras de segurança (RLS), o bucket de fotos e as categorias/profissões iniciais. Pode rodar de novo sem perder dados.
3. **Authentication → Providers → Email**: deixe habilitado.
   - **E-mail com código (recomendado):** deixe **"Confirm email" LIGADO**. Quem cria a conta recebe um código de 6 números e só entra depois de digitá-lo; assim só e-mails reais chegam à aprovação. Para isso funcionar em uso real é preciso um **servidor de e-mail próprio**, porque o padrão do Supabase envia só poucas mensagens por hora (erro "email rate limit exceeded"):
     1. **Authentication → Emails → SMTP Settings**: ligue *Enable custom SMTP* e preencha (exemplo com Gmail, que exige verificação em duas etapas e uma **senha de app**): *Host* `smtp.gmail.com`, *Port* `465`, *User* o seu Gmail, *Password* a senha de app de 16 letras, *Sender email* o mesmo Gmail, *Sender name* `Conecta Manaus`.
     2. **Authentication → Emails → Templates → Confirm sign up**: cole o assunto e o corpo de `supabase/email-templates/confirm-signup.html` (ele mostra o código `{{ .Token }}`).
     3. **Authentication → Rate Limits**: com SMTP próprio, ajuste *Rate limit for sending emails* (ex.: 100 por hora).
   - Sem SMTP próprio, desligue "Confirm email" (a pessoa entra assim que cria a conta). O app funciona nos dois modos.
   - O mesmo limite vale para "esqueci minha senha" (envia e-mail): com o SMTP próprio configurado, ele também passa a funcionar bem.
4. **Authentication → URL Configuration**: em **Site URL** coloque o endereço final do app (passo 3 abaixo). Em **Redirect URLs** adicione o mesmo endereço (e `http://localhost:8080` para testes). Isso faz “esqueci minha senha” e confirmação de e-mail voltarem para o app.
5. **Project Settings → API**: copie a **Project URL** e a chave **anon / publishable**.
6. Abra `js/config.js` e preencha:
   ```js
   SUPABASE_URL: 'https://SEUPROJETO.supabase.co',
   SUPABASE_ANON_KEY: 'sua-chave-anon-ou-publishable',
   ```
   ✅ A chave *anon/publishable* é pública por desenho (a proteção são as regras RLS).
   ❌ **Nunca** use a `service_role`/`secret` aqui — o app se recusa a abrir se detectá-la.

### Criar o primeiro administrador
1. Abra o app e crie uma conta normal (ex.: pelo botão **Cadastrar**/**Entrar → Criar conta**) com o e-mail do administrador. (Ou **Authentication → Users → Add user**.)
2. No **SQL Editor** rode (troque o e-mail):
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'seu-email@exemplo.com';
   ```
3. Entre em `https://SEU-SITE/#/admin` com esse e-mail e senha. Para dar acesso a outra pessoa, repita o passo 2.

Administrador não é definido por nada no código do site: só quem está na tabela `admins` (que ninguém consegue alterar pelo app) passa nas regras do banco.

## 2) Testar no seu computador
```bash
npm start            # abre http://localhost:8080   (ou: python3 -m http.server 8080)
```
Se a tela mostrar “Falta configurar o banco de dados”, revise o `js/config.js`.

## 3) Colocar no ar (grátis)
Escolha uma opção — todas servem a pasta inteira como site estático:

- **Netlify** (mais fácil): em https://app.netlify.com/drop arraste a pasta do projeto. O arquivo `_headers` já aplica os cabeçalhos de segurança.
- **Cloudflare Pages**: *Create project → Upload assets* (ou conecte o GitHub). Build command: vazio. Output: raiz.
- **Vercel**: `npx vercel --prod` na pasta (ou importe o repositório). Framework: *Other*.
- **GitHub Pages**: suba os arquivos num repositório, *Settings → Pages → Deploy from branch → main / (root)*.

Depois de publicar: volte ao Supabase (**Authentication → URL Configuration**) e informe o endereço final. Domínio próprio (ex.: `planaltoconecta.com.br`): configure no painel da hospedagem e atualize o *Site URL*.

Ao atualizar o app, publique os arquivos novamente (o service worker busca sempre a versão nova quando há internet).

## 4) Virar app Android (opcional)
- **Instalar direto do navegador**: no Chrome Android, menu ⋮ → *Instalar app* (ou o botão “Instalar app” que aparece no topo).
- **Arquivo APK / Google Play**: use **https://www.pwabuilder.com** — informe o endereço do site, escolha *Android* e baixe o pacote (TWA). Para a Play Store é preciso conta de desenvolvedor Google (taxa única) e hospedar o arquivo `/.well-known/assetlinks.json` que o PWABuilder fornece.

## 4b) Publicar na Google Play
Tudo está em **`store/LISTING.md`** (textos da ficha, respostas dos formulários, passo a passo) e **`store/assets/`** (ícone, imagem de destaque e capturas de tela). O site já tem a **política de privacidade** (`privacidade.html`) e a página de **exclusão de conta** (`excluir-conta.html`) exigidas pela Play, e o app permite excluir a conta inteira em *Minha conta*.

## 5) Rotina do administrador
- **Resumo**: cadastros, pendências, visitas, buscas, cliques no WhatsApp, por comunidade/categoria.
- **Profissionais**: filtro *Aguardando aprovação* → conferir foto/nome/WhatsApp → **Aprovar** ou **Rejeitar** (o motivo aparece para o trabalhador, que pode corrigir e reenviar). **Destacar** coloca o perfil no topo e na seção “em destaque”. **Suspender** tira do ar sem apagar.
- **Denúncias**: ver, resolver, descartar ou rejeitar o profissional já pela denúncia.
- **Categorias**: criar/editar/ocultar categorias e profissões; ícone escolhido numa lista.

## Segurança — resumo
- Visitantes só leem a view `workers_public` (aprovados, sem `user_id`/motivos) e a função `search_workers`. A tabela `workers` só é legível pelo dono e pelo administrador.
- O trabalhador **não consegue** se aprovar, se destacar ou mudar `user_id` (trigger `workers_guard`); fotos só dentro da própria pasta no Storage; limite de 12 fotos e 5 MB (JPEG/PNG/WebP).
- Denúncias: qualquer pessoa cria, só o administrador lê. Estatísticas gravam apenas tipo de evento — sem IP nem dados pessoais.
- Todo texto de usuário é escapado na tela (teste de XSS incluso). CSP restringe scripts à própria origem.
- Limites conhecidos do MVP: o registro de eventos (`track_event`) é aberto e pode ser inflado por abuso; para volume alto, ative *CAPTCHA* e limites de requisição no Supabase (Authentication → Attack Protection).

## Testes
```bash
npm install                 # só para o Playwright (testes de interface)
npm run test:unit           # utilitários: WhatsApp, busca, validações
npm run test:db             # PostgreSQL local: schema + RLS + busca + rede social/VIP (≈160 verificações)
npm run test:e2e            # navegador: fluxos completos com um Supabase simulado
```
`test:db` precisa de PostgreSQL local (`tests/db/run.sh` cria um banco temporário e simula os schemas `auth`/`storage`).
`test:e2e` usa um **mock** do Supabase (`tests/e2e/mock-supabase.js`) — as regras reais de segurança são validadas em `test:db`. **Antes de divulgar, faça um teste manual de ponta a ponta no seu projeto Supabase real** (cadastrar → aprovar → buscar → WhatsApp).

## Ideias para a próxima versão
Login por telefone (SMS), denúncia de publicações e comentários, renovação automática do VIP (assinatura), painel por comunidade, moderação de fotos.
