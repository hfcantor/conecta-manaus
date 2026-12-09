-- =====================================================================
--  CONECTA MANAUS — Banco de dados (Supabase / PostgreSQL)
--  Rode este arquivo INTEIRO no "SQL Editor" do Supabase (uma vez).
--  É idempotente: pode ser executado novamente sem apagar dados.
-- =====================================================================

-- Extensão para buscar sem se importar com acentos (pedreiro = pedréiro)
create extension if not exists unaccent with schema extensions;

-- Bairros oficiais de Manaus (63 da Lei 1.401/2010 + Colônia Japonesa, Lei 3.594/2025).
-- Manter igual a ZONES em js/utils.js.
create or replace function public.community_list()
returns text[] language sql immutable set search_path = public as $$
  select array['Adrianópolis', 'Aleixo', 'Chapada', 'Flores', 'Nossa Senhora das Graças', 'Parque 10 de Novembro', 'São Geraldo',
    'Alvorada', 'Bairro da Paz', 'Dom Pedro', 'Planalto', 'Redenção',
    'Cidade de Deus', 'Cidade Nova', 'Colônia Japonesa', 'Colônia Santo Antônio', 'Colônia Terra Nova', 'Lago Azul', 'Monte das Oliveiras', 'Nova Cidade', 'Novo Aleixo', 'Novo Israel', 'Santa Etelvina',
    'Betânia', 'Cachoeirinha', 'Centro', 'Colônia Oliveira Machado', 'Crespo', 'Distrito Industrial I', 'Educandos', 'Japiim', 'Morro da Liberdade', 'Nossa Senhora Aparecida', 'Petrópolis', 'Praça 14 de Janeiro', 'Presidente Vargas', 'Raiz', 'Santa Luzia', 'São Francisco', 'São Lázaro', 'Vila Buriti',
    'Armando Mendes', 'Colônia Antônio Aleixo', 'Coroado', 'Distrito Industrial II', 'Gilberto Mestrinho', 'Jorge Teixeira', 'Mauazinho', 'Puraquequara', 'São José Operário', 'Tancredo Neves', 'Zumbi dos Palmares',
    'Compensa', 'Glória', 'Lírio do Vale', 'Nova Esperança', 'Ponta Negra', 'Santo Agostinho', 'Santo Antônio', 'São Jorge', 'São Raimundo', 'Tarumã', 'Tarumã-Açu', 'Vila da Prata']::text[];
$$;

-- ---------------------------------------------------------------------
-- 1. TABELAS
-- ---------------------------------------------------------------------

-- Categorias de profissões (gerenciadas pelo administrador)
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  name        text not null check (char_length(trim(name)) between 2 and 60),
  icon        text not null default 'briefcase',
  sort_order  int  not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Profissões sugeridas (a lista do formulário). Trabalhador pode digitar outra.
create table if not exists public.professions (
  id          uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 2 and 60),
  icon        text not null default 'briefcase',
  sort_order  int  not null default 0,
  active      boolean not null default true,
  unique (category_id, name)
);

-- Administradores (quem está aqui acessa o painel). Veja README para criar o primeiro.
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Cadastro dos profissionais (1 por conta)
create table if not exists public.workers (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null unique references auth.users(id) on delete cascade,
  full_name         text not null check (char_length(trim(full_name)) between 3 and 120),
  photo_path        text,
  profession        text not null check (char_length(trim(profession)) between 2 and 80),
  profession_id     uuid references public.professions(id) on delete set null,
  category_id       uuid references public.categories(id) on delete set null,
  custom_profession boolean not null default false,
  community         text not null check (community = any(public.community_list())),
  serves_communities text[] not null default '{}'
                    check (cardinality(serves_communities) between 1 and 64
                           and serves_communities <@ public.community_list()),
  description       text not null check (char_length(trim(description)) between 10 and 1000),
  services          text[] not null default '{}' check (cardinality(services) <= 15),
  -- Formato salvo: 55 + DDD (2) + 9 + 8 dígitos  => ex.: 5593999999999
  whatsapp          text not null check (whatsapp ~ '^55[1-9][0-9]9[0-9]{8}$'),
  status            text not null default 'pending' check (status in ('pending','approved','rejected')),
  featured          boolean not null default false,
  rejection_reason  text check (char_length(rejection_reason) <= 300),
  approved_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists workers_status_idx    on public.workers (status, created_at desc);
create index if not exists workers_category_idx  on public.workers (category_id);
create index if not exists workers_community_idx on public.workers (community);

-- Galeria de trabalhos realizados
create table if not exists public.worker_photos (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  path       text not null check (char_length(path) between 5 and 300),
  sort_order int  not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists worker_photos_worker_idx on public.worker_photos (worker_id, sort_order);

-- Denúncias
create table if not exists public.reports (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  reason     text not null check (reason in ('golpe','perfil_falso','numero_errado','conteudo_improprio','outro')),
  details    text check (char_length(details) <= 500),
  contact    text check (char_length(contact) <= 100),
  status     text not null default 'open' check (status in ('open','resolved','dismissed')),
  admin_note text check (char_length(admin_note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists reports_status_idx on public.reports (status, created_at desc);

-- Eventos de acesso (para as estatísticas). Sem dados pessoais.
create table if not exists public.events (
  id         bigint generated always as identity primary key,
  type       text not null check (type in ('visit','search','profile_view','whatsapp_click')),
  worker_id  uuid references public.workers(id) on delete set null,
  community  text,
  term       text check (char_length(term) <= 80),
  created_at timestamptz not null default now()
);
create index if not exists events_created_idx on public.events (created_at desc);
create index if not exists events_worker_idx  on public.events (worker_id, type);

-- ===================== REDE SOCIAL / VIP (v2) =====================

-- VIP: até quando o profissional tem destaque pago (null = não é VIP)
alter table public.workers add column if not exists vip_until timestamptz;

-- Nome de quem usa o app sem ser profissional (clientes). Profissionais usam o nome do cadastro.
create table if not exists public.profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 2 and 60),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Avaliações (1 por pessoa por profissional) + resposta do profissional
create table if not exists public.reviews (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  author_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  rating     smallint not null check (rating between 1 and 5),
  comment    text check (char_length(comment) <= 600),
  reply      text check (char_length(reply) <= 600),
  reply_at   timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (worker_id, author_id)
);
create index if not exists reviews_worker_idx on public.reviews (worker_id, created_at desc);

-- Publicações do feed (só profissionais aprovados publicam)
create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  author_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body       text not null default '' check (char_length(body) <= 1500),
  photos     text[] not null default '{}' check (cardinality(photos) <= 4),
  created_at timestamptz not null default now(),
  check (char_length(trim(body)) > 0 or cardinality(photos) > 0)
);
create index if not exists posts_created_idx on public.posts (created_at desc);
alter table public.posts add column if not exists views int not null default 0 check (views >= 0);
create index if not exists posts_worker_idx  on public.posts (worker_id, created_at desc);

create table if not exists public.post_likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  author_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body       text not null check (char_length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);

-- Seguir profissionais
create table if not exists public.follows (
  follower_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  worker_id   uuid not null references public.workers(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, worker_id)
);
create index if not exists follows_worker_idx on public.follows (worker_id);

-- Chat: uma conversa por (cliente, profissional)
create table if not exists public.conversations (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references auth.users(id) on delete cascade,
  worker_id       uuid not null references public.workers(id) on delete cascade,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  unique (client_id, worker_id)
);
create index if not exists conversations_client_idx on public.conversations (client_id, last_message_at desc);
create index if not exists conversations_worker_idx on public.conversations (worker_id, last_message_at desc);

create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body            text not null check (char_length(trim(body)) between 1 and 2000),
  created_at      timestamptz not null default now(),
  read_at         timestamptz
);
create index if not exists messages_conv_idx on public.messages (conversation_id, created_at);

-- Notificações (sininho) — criadas só pelo banco (gatilhos)
create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  type       text not null,
  title      text not null check (char_length(title) <= 120),
  body       text check (char_length(body) <= 300),
  link       text check (char_length(link) <= 200),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- Celulares/navegadores que aceitaram receber avisos (Web Push)
create table if not exists public.web_push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists web_push_user_idx on public.web_push_subscriptions (user_id);

-- Planos VIP (o administrador pode mudar preço e dias aqui)
create table if not exists public.vip_plans (
  code   text primary key check (code in ('mensal','anual')),
  name   text not null,
  price  numeric(10,2) not null check (price > 0),
  days   int not null check (days between 1 and 800),
  active boolean not null default true
);

-- Pagamentos do VIP (Mercado Pago). Só o servidor (Edge Function) grava.
create table if not exists public.vip_payments (
  id               uuid primary key default gen_random_uuid(),
  worker_id        uuid references public.workers(id) on delete set null,
  user_id          uuid references auth.users(id) on delete set null,
  plan             text not null references public.vip_plans(code),
  amount           numeric(10,2) not null,
  days             int not null,
  status           text not null default 'pending' check (status in ('pending','paid','failed')),
  mp_preference_id text,
  mp_payment_id    text unique,
  created_at       timestamptz not null default now(),
  paid_at          timestamptz
);
create index if not exists vip_payments_user_idx on public.vip_payments (user_id, created_at desc);

-- Termos de Uso, bloqueios, suspensões e denúncias de conteúdo (exigências da Play Store)
create table if not exists public.terms_acceptance (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  version     text not null check (char_length(version) <= 20),
  accepted_at timestamptz not null default now()
);

create table if not exists public.banned_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  reason     text check (char_length(reason) <= 300),
  created_at timestamptz not null default now()
);

create table if not exists public.user_blocks (
  blocker_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

create table if not exists public.content_reports (
  id             uuid primary key default gen_random_uuid(),
  target_type    text not null check (target_type in ('post','comment','review','conversation')),
  target_id      uuid not null,
  target_user_id uuid references auth.users(id) on delete set null,
  reporter_id    uuid references auth.users(id) on delete set null,
  reason         text not null check (reason in ('spam','ofensivo','golpe','sexual','violencia','outro')),
  details        text check (char_length(details) <= 500),
  snapshot       text check (char_length(snapshot) <= 2000),
  status         text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at     timestamptz not null default now()
);
create index if not exists content_reports_status_idx on public.content_reports (status, created_at desc);

-- Configurações internas (URL e segredo do envio de avisos). Ninguém lê pela API.
create schema if not exists private;
create table if not exists private.settings (
  key   text primary key,
  value text not null
);

-- ---------------------------------------------------------------------
-- 2. FUNÇÕES AUXILIARES
-- ---------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.owns_worker(p_worker uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workers where id = p_worker and user_id = auth.uid());
$$;

create or replace function public.worker_is_public(p_worker uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workers where id = p_worker and status = 'approved');
$$;

-- ---------------------------------------------------------------------
-- 3. TRIGGERS DE PROTEÇÃO
-- ---------------------------------------------------------------------

-- Impede que o próprio trabalhador se aprove, se destaque etc.
-- (auth.uid() nulo = SQL Editor / service role: sem restrição.)
create or replace function public.workers_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
begin
  new.full_name   := trim(new.full_name);
  new.profession  := trim(new.profession);
  new.description := trim(new.description);

  if tg_op = 'INSERT' then
    if auth.uid() is not null and not v_admin then
      new.status := 'pending';
      new.featured := false;
      new.rejection_reason := null;
      new.approved_at := null;
      new.vip_until := null;
    end if;
    if new.status = 'approved' and new.approved_at is null then
      new.approved_at := now();
    end if;
    return new;
  end if;

  -- UPDATE
  new.updated_at := now();
  if auth.uid() is not null and not v_admin then
    new.user_id          := old.user_id;
    new.featured         := old.featured;
    new.vip_until        := old.vip_until;
    new.approved_at      := old.approved_at;
    new.rejection_reason := old.rejection_reason;
    new.status           := old.status;
    if old.status = 'rejected' then
      -- corrigiu e reenviou: volta para a fila de aprovação
      new.status := 'pending';
      new.rejection_reason := null;
    elsif old.status = 'approved'
          and (new.whatsapp is distinct from old.whatsapp
               or new.full_name is distinct from old.full_name) then
      -- trocar nome ou WhatsApp exige nova aprovação (evita golpe pós-aprovação)
      new.status := 'pending';
      new.approved_at := null;
      new.featured := false;
    end if;
  else
    if new.status is distinct from old.status then
      if new.status = 'approved' then
        new.approved_at := now();
        new.rejection_reason := null;
      elsif new.status = 'pending' then
        new.approved_at := null;
      end if;
    end if;
    if new.status <> 'approved' then new.featured := false; end if;
  end if;
  return new;
end $$;

drop trigger if exists workers_guard_trg on public.workers;
create trigger workers_guard_trg before insert or update on public.workers
  for each row execute function public.workers_guard();

-- Máximo de 12 fotos na galeria de cada trabalhador
create or replace function public.photos_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.worker_photos where worker_id = new.worker_id) >= 12 then
    raise exception 'Limite de 12 fotos por profissional.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists photos_limit_trg on public.worker_photos;
create trigger photos_limit_trg before insert on public.worker_photos
  for each row execute function public.photos_limit();

-- ---------------------------------------------------------------------
-- 4. VIEW PÚBLICA (só profissionais aprovados, só colunas seguras)
-- ---------------------------------------------------------------------
-- A view roda com os privilégios do dono (de propósito): é a ÚNICA porta
-- pela qual visitantes sem login enxergam profissionais, e ela só entrega
-- aprovados e sem user_id / motivo de rejeição.
create or replace view public.workers_public as
select
  w.id, w.full_name, w.photo_path, w.profession, w.profession_id,
  w.category_id, c.slug as category_slug, c.name as category_name,
  w.community, w.serves_communities, w.description, w.services,
  w.whatsapp, w.featured, w.created_at, w.approved_at,
  coalesce((select array_agg(p.path order by p.sort_order, p.created_at)
              from public.worker_photos p where p.worker_id = w.id), '{}'::text[]) as gallery,
  -- v2: VIP, avaliações e seguidores (colunas novas sempre no FIM da view)
  coalesce(w.vip_until > now(), false) as vip,
  (select round(avg(r.rating)::numeric, 1) from public.reviews r where r.worker_id = w.id) as rating_avg,
  (select count(*)::int from public.reviews r where r.worker_id = w.id) as rating_count,
  (select count(*)::int from public.follows f where f.worker_id = w.id) as followers_count
from public.workers w
left join public.categories c on c.id = w.category_id
where w.status = 'approved';

-- ---------------------------------------------------------------------
-- 5. PESQUISA
-- ---------------------------------------------------------------------
-- p_terms: palavras já limpas pelo app ("preciso de um pedreiro" -> {pedreiro}).
-- Todas as palavras precisam aparecer no nome/profissão/categoria/serviços/descrição.
create or replace function public.search_workers(
  p_terms      text[]  default null,
  p_category   text    default null,   -- slug da categoria
  p_community  text    default null,   -- mora OU atende na comunidade
  p_profession text    default null,
  p_service    text    default null,   -- trecho de um serviço oferecido
  p_limit      int     default 24,
  p_offset     int     default 0,
  p_sort       text    default 'relevance',  -- 'relevance' (destaques primeiro) ou 'recent'
  p_featured   boolean default null          -- true = somente destaques (admin ou VIP)
) returns setof public.workers_public
language sql stable set search_path = public, extensions as $$
  with base as (
    select w.*,
      lower(unaccent(concat_ws(' ', w.profession, w.category_name))) as key_text,
      lower(unaccent(concat_ws(' ', w.profession, w.category_name, w.full_name, w.description,
                               array_to_string(w.services, ' '), w.community))) as full_text
    from public.workers_public w
    where (p_featured   is null or (w.featured or w.vip) = p_featured)
      and (p_category   is null or w.category_slug = p_category)
      and (p_community  is null or w.community = p_community or p_community = any (w.serves_communities))
      and (p_profession is null or lower(unaccent(w.profession)) = lower(unaccent(p_profession)))
      and (p_service    is null or lower(unaccent(array_to_string(w.services, ' '))) like '%' ||
             replace(replace(lower(unaccent(p_service)), '%', ''), '_', '') || '%')
  )
  select b.id, b.full_name, b.photo_path, b.profession, b.profession_id, b.category_id,
         b.category_slug, b.category_name, b.community, b.serves_communities, b.description,
         b.services, b.whatsapp, b.featured, b.created_at, b.approved_at, b.gallery,
         b.vip, b.rating_avg, b.rating_count, b.followers_count
  from base b
  where p_terms is null or cardinality(p_terms) = 0 or not exists (
    select 1 from unnest(p_terms) t
    where t is not null and trim(t) <> ''
      and position(lower(unaccent(trim(t))) in b.full_text) = 0)
  order by
    (case when p_sort = 'recent' then 0
          when p_terms is null or cardinality(p_terms) = 0 or not exists (
            select 1 from unnest(p_terms) t
            where t is not null and trim(t) <> ''
              and position(lower(unaccent(trim(t))) in b.key_text) = 0) then 0 else 1 end),
    (case when p_sort = 'recent' then false else b.vip end) desc,
    (case when p_sort = 'recent' then false else b.featured end) desc,
    coalesce(b.approved_at, b.created_at) desc
  limit greatest(1, least(coalesce(p_limit, 24), 100))
  offset greatest(0, coalesce(p_offset, 0));
$$;

-- ---------------------------------------------------------------------
-- 6. ESTATÍSTICAS
-- ---------------------------------------------------------------------

-- Registra visitas, buscas, perfis abertos e cliques no WhatsApp (anônimo).
create or replace function public.track_event(
  p_type text, p_worker uuid default null, p_community text default null, p_term text default null
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_type not in ('visit','search','profile_view','whatsapp_click') then return; end if;
  if p_worker is not null and not public.worker_is_public(p_worker) then return; end if;
  if p_community is not null and not (p_community = any(public.community_list())) then p_community := null; end if;
  insert into public.events (type, worker_id, community, term)
  values (p_type, p_worker, p_community, left(nullif(trim(p_term), ''), 80));
end $$;

-- Painel do próprio trabalhador: quantas pessoas viram / chamaram.
create or replace function public.my_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile_views_30d', count(*) filter (where e.type = 'profile_view' and e.created_at > now() - interval '30 days'),
    'whatsapp_clicks_30d', count(*) filter (where e.type = 'whatsapp_click' and e.created_at > now() - interval '30 days'),
    'profile_views_total', count(*) filter (where e.type = 'profile_view'),
    'whatsapp_clicks_total', count(*) filter (where e.type = 'whatsapp_click'))
  from public.events e
  join public.workers w on w.id = e.worker_id
  where w.user_id = auth.uid();
$$;

-- Estatísticas completas do painel administrativo.
create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.admin_guard('admin_stats') then return null; end if;
  select jsonb_build_object(
    'workers', (select jsonb_build_object(
        'total', count(*),
        'pending', count(*) filter (where status = 'pending'),
        'approved', count(*) filter (where status = 'approved'),
        'rejected', count(*) filter (where status = 'rejected'),
        'featured', count(*) filter (where featured)) from public.workers),
    'reports_open', (select count(*) from public.reports where status = 'open'),
    'events_30d', (select jsonb_build_object(
        'visit', count(*) filter (where type = 'visit'),
        'search', count(*) filter (where type = 'search'),
        'profile_view', count(*) filter (where type = 'profile_view'),
        'whatsapp_click', count(*) filter (where type = 'whatsapp_click'))
        from public.events where created_at > now() - interval '30 days'),
    'by_community', coalesce((select jsonb_agg(jsonb_build_object('name', community, 'count', n) order by n desc)
        from (select community, count(*) n from public.workers where status = 'approved' group by community) x), '[]'),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'count', n) order by n desc)
        from (select coalesce(c.name, 'Outras') as name, count(*) n
                from public.workers w left join public.categories c on c.id = w.category_id
               where w.status = 'approved' group by 1) x), '[]'),
    'daily', coalesce((select jsonb_agg(jsonb_build_object(
          'day', d::date,
          'visits', (select count(*) from public.events e where e.type = 'visit' and e.created_at::date = d::date),
          'whatsapp', (select count(*) from public.events e where e.type = 'whatsapp_click' and e.created_at::date = d::date),
          'signups', (select count(*) from public.workers w where w.created_at::date = d::date)
        ) order by d)
        from generate_series(current_date - 13, current_date, interval '1 day') d), '[]'),
    'top_workers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'profession', profession, 'views', v, 'clicks', c) order by v desc)
        from (select w.id, w.full_name, w.profession,
                     count(*) filter (where e.type = 'profile_view') v,
                     count(*) filter (where e.type = 'whatsapp_click') c
                from public.events e join public.workers w on w.id = e.worker_id
               where e.created_at > now() - interval '30 days'
               group by w.id, w.full_name, w.profession
               order by v desc limit 5) x), '[]'),
    'top_searches', coalesce((select jsonb_agg(jsonb_build_object('term', term, 'count', n) order by n desc)
        from (select lower(term) term, count(*) n from public.events
               where type = 'search' and term is not null and created_at > now() - interval '30 days'
               group by 1 order by n desc limit 8) x), '[]')
  ) into r;
  return r;
end $$;


-- Exclusão da própria conta (exigência da Google Play / LGPD): apaga o usuário e,
-- em cascata, cadastro, fotos (linhas) e permissão de admin. O app apaga os
-- arquivos do Storage antes de chamar esta função.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ---------------------------------------------------------------------
-- 7. SEGURANÇA: RLS (Row Level Security)
-- ---------------------------------------------------------------------
alter table public.categories    enable row level security;
alter table public.professions   enable row level security;
alter table public.admins        enable row level security;
alter table public.workers       enable row level security;
alter table public.worker_photos enable row level security;
alter table public.reports       enable row level security;
alter table public.events        enable row level security;

-- Começa sem permissão nenhuma e libera só o necessário
revoke all on public.categories, public.professions, public.admins, public.workers,
              public.worker_photos, public.reports, public.events, public.workers_public
  from anon, authenticated;
revoke all on function public.is_admin(), public.owns_worker(uuid), public.worker_is_public(uuid),
              public.track_event(text, uuid, text, text), public.my_stats(), public.admin_stats(),
              public.search_workers(text[], text, text, text, text, int, int, text, boolean)
  from public, anon, authenticated;
-- funções de gatilho não precisam ser chamáveis pela API
revoke all on function public.workers_guard(), public.photos_limit() from public, anon, authenticated;

grant select on public.categories, public.professions, public.workers_public to anon, authenticated;
grant select on public.worker_photos to anon, authenticated;
grant select, insert, update, delete on public.workers to authenticated;
grant insert, delete on public.worker_photos to authenticated;
grant select, insert, update, delete on public.categories, public.professions to authenticated;
grant select on public.admins to authenticated;
grant insert on public.reports to anon, authenticated;
grant select, update, delete on public.reports to authenticated;

grant execute on function public.is_admin(), public.owns_worker(uuid), public.worker_is_public(uuid)
  to anon, authenticated;
grant execute on function public.search_workers(text[], text, text, text, text, int, int, text, boolean) to anon, authenticated;
grant execute on function public.track_event(text, uuid, text, text) to anon, authenticated;
grant execute on function public.my_stats(), public.admin_stats() to authenticated;
revoke all on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- categories / professions
drop policy if exists categories_read   on public.categories;
drop policy if exists categories_admin  on public.categories;
create policy categories_read  on public.categories for select using (active or public.is_admin());
create policy categories_admin on public.categories for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists professions_read  on public.professions;
drop policy if exists professions_admin on public.professions;
create policy professions_read  on public.professions for select using (active or public.is_admin());
create policy professions_admin on public.professions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- admins: cada um só enxerga a si mesmo (para o app saber se é admin)
drop policy if exists admins_self on public.admins;
create policy admins_self on public.admins for select to authenticated using (user_id = auth.uid());

-- workers (tabela completa): só o dono e o administrador
drop policy if exists workers_select on public.workers;
drop policy if exists workers_insert on public.workers;
drop policy if exists workers_update on public.workers;
drop policy if exists workers_delete on public.workers;
create policy workers_select on public.workers for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy workers_insert on public.workers for insert to authenticated
  with check (user_id = auth.uid());
create policy workers_update on public.workers for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy workers_delete on public.workers for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- galeria
drop policy if exists photos_select on public.worker_photos;
drop policy if exists photos_insert on public.worker_photos;
drop policy if exists photos_delete on public.worker_photos;
create policy photos_select on public.worker_photos for select
  using (public.worker_is_public(worker_id) or public.owns_worker(worker_id) or public.is_admin());
create policy photos_insert on public.worker_photos for insert to authenticated
  with check (public.owns_worker(worker_id) or public.is_admin());
create policy photos_delete on public.worker_photos for delete to authenticated
  using (public.owns_worker(worker_id) or public.is_admin());

-- denúncias: qualquer pessoa pode denunciar; só admin lê/gerencia
drop policy if exists reports_insert on public.reports;
drop policy if exists reports_admin  on public.reports;
create policy reports_insert on public.reports for insert to anon, authenticated
  with check (status = 'open' and admin_note is null and public.worker_is_public(worker_id));
create policy reports_admin on public.reports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- events: ninguém acessa direto (apenas pelas funções acima)

-- ---------------------------------------------------------------------
-- 8. STORAGE (fotos)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('worker-photos', 'worker-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Cada pessoa só grava dentro da própria pasta: <id-do-usuario>/arquivo.jpg
-- (leitura pública das imagens é pelo bucket público; esta regra de SELECT é necessária
--  para a pessoa conseguir APAGAR os próprios arquivos pela API do Storage)
drop policy if exists "worker photos read own" on storage.objects;
create policy "worker photos read own" on storage.objects for select to authenticated
  using (bucket_id = 'worker-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "worker photos upload" on storage.objects;
drop policy if exists "worker photos update" on storage.objects;
drop policy if exists "worker photos delete" on storage.objects;
create policy "worker photos upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'worker-photos'
              and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "worker photos update" on storage.objects for update to authenticated
  using (bucket_id = 'worker-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "worker photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'worker-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------------------------------------------------------------------
-- 9. CATEGORIAS E PROFISSÕES INICIAIS (dados de referência, não cadastros)
-- ---------------------------------------------------------------------
insert into public.categories (slug, name, icon, sort_order) values
  ('construcao',      'Construção',      'hard-hat',     1),
  ('transporte',      'Transporte',      'truck',        2),
  ('beleza',          'Beleza',          'scissors',     3),
  ('comercio',        'Comércio',        'store',        4),
  ('servicos-gerais', 'Serviços Gerais', 'wrench',       5)
on conflict (slug) do nothing;

insert into public.professions (category_id, name, icon, sort_order)
select c.id, p.name, p.icon, p.ord
from (values
  ('construcao','Pedreiro','brick-wall',1),
  ('construcao','Ajudante de pedreiro','hand-helping',2),
  ('construcao','Pintor','paint-roller',3),
  ('construcao','Eletricista','zap',4),
  ('construcao','Encanador','droplets',5),
  ('construcao','Carpinteiro','axe',6),
  ('construcao','Servente','shovel',7),
  ('construcao','Azulejista','grid-3x3',8),
  ('transporte','Motorista de carro','car-front',1),
  ('transporte','Motorista de caminhão','truck',2),
  ('transporte','Motorista de van','van',3),
  ('transporte','Mototaxista','motorbike',4),
  ('transporte','Frete e mudanças','package',5),
  ('transporte','Transporte de passageiros','bus-front',6),
  ('beleza','Barbeiro','scissors',1),
  ('beleza','Cabeleireiro','sparkles',2),
  ('beleza','Manicure','wand-sparkles',3),
  ('beleza','Maquiador','brush',4),
  ('comercio','Vendedores','shopping-bag',1),
  ('comercio','Lojas','store',2),
  ('comercio','Mercadinhos','shopping-cart',3),
  ('comercio','Distribuidoras','warehouse',4),
  ('servicos-gerais','Diarista','brush-cleaning',1),
  ('servicos-gerais','Jardineiro','sprout',2),
  ('servicos-gerais','Mecânico','wrench',3),
  ('servicos-gerais','Técnico de celular','smartphone-charging',4),
  ('servicos-gerais','Instalador','drill',5),
  ('servicos-gerais','Entregador','bike',6),
  ('servicos-gerais','Cozinheiro','chef-hat',7)
) as p(cat, name, icon, ord)
join public.categories c on c.slug = p.cat
on conflict (category_id, name) do nothing;

-- =====================================================================
-- 10. REDE SOCIAL, AVALIAÇÕES, CHAT, NOTIFICAÇÕES E VIP (v2)
-- =====================================================================

-- ---------- Quem é quem (nome e foto públicos de qualquer usuário) ----------
-- Profissional aprovado: nome/foto do cadastro. Cliente: nome do perfil.
-- Função interna (não exposta), usada pelas views abaixo.
create or replace function public.person(p_user uuid)
returns table (name text, photo_path text, worker_id uuid)
language sql stable security definer set search_path = public as $$
  select coalesce(w.full_name, pr.display_name, 'Usuário'),
         w.photo_path,
         w.id
  from (select p_user as uid) u
  left join public.workers w on w.user_id = u.uid and w.status = 'approved'
  left join public.profiles pr on pr.user_id = u.uid;
$$;

create or replace function public.has_name(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = p_user)
      or exists (select 1 from public.workers where user_id = p_user);
$$;

create or replace function public.worker_owner(p_worker uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select user_id from public.workers where id = p_worker;
$$;

-- ---------- Notificações + aviso no celular ----------
-- Cria a notificação e, se o envio de avisos estiver configurado, chama a
-- Edge Function "enviar-push" de forma assíncrona (pg_net). Nunca falha a ação principal.
create or replace function public.notify(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_url text; v_secret text;
begin
  if p_user is null or p_user = auth.uid() then return; end if;
  insert into public.notifications (user_id, type, title, body, link)
  values (p_user, p_type, left(p_title, 120), left(p_body, 300), left(p_link, 200));
  begin
    select value into v_url from private.settings where key = 'push_url';
    select value into v_secret from private.settings where key = 'push_secret';
    if v_url is not null and v_secret is not null and to_regproc('net.http_post') is not null then
      execute 'select net.http_post(url := $1, body := $2, headers := $3)'
        using v_url,
              jsonb_build_object('user_id', p_user, 'title', left(p_title, 120), 'body', left(coalesce(p_body, ''), 300), 'link', coalesce(p_link, '#/notificacoes')),
              jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret);
    end if;
  exception when others then
    raise warning 'push não enviado: %', sqlerrm;
  end;
end $$;

-- ---------- Avaliações ----------
create or replace function public.reviews_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_admin boolean := public.is_admin(); v_uid uuid := auth.uid();
begin
  new.comment := nullif(trim(new.comment), '');
  new.reply   := nullif(trim(new.reply), '');
  if tg_op = 'INSERT' then
    if v_uid is not null and not v_admin then
      new.author_id := v_uid;
      new.reply := null; new.reply_at := null;
      if not public.worker_is_public(new.worker_id) then
        raise exception 'Profissional não encontrado.' using errcode = 'P0001';
      end if;
      if public.owns_worker(new.worker_id) then
        raise exception 'Você não pode avaliar o seu próprio perfil.' using errcode = 'P0001';
      end if;
      if not public.has_name(v_uid) then
        raise exception 'Informe seu nome antes de avaliar.' using errcode = 'P0001';
      end if;
    end if;
    return new;
  end if;
  new.updated_at := now();
  if v_uid is not null and not v_admin then
    new.worker_id := old.worker_id; new.author_id := old.author_id; new.created_at := old.created_at;
    if v_uid = old.author_id then
      new.reply := old.reply; new.reply_at := old.reply_at;     -- autor só muda nota/comentário
    elsif public.owns_worker(old.worker_id) then
      new.rating := old.rating; new.comment := old.comment;     -- profissional só responde
      new.reply_at := case when new.reply is distinct from old.reply then now() else old.reply_at end;
    else
      raise exception 'Sem permissão.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists reviews_guard_trg on public.reviews;
create trigger reviews_guard_trg before insert or update on public.reviews
  for each row execute function public.reviews_guard();

create or replace function public.reviews_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if tg_op = 'INSERT' then
    select name into v_name from public.person(new.author_id);
    perform public.notify(public.worker_owner(new.worker_id), 'review',
      v_name || ' avaliou você com ' || new.rating || ' estrela' || case when new.rating > 1 then 's' else '' end,
      coalesce(new.comment, ''), '#/profissional/' || new.worker_id || '?aba=avaliacoes');
  elsif new.reply is not null and new.reply is distinct from old.reply then
    select name into v_name from public.person(public.worker_owner(new.worker_id));
    perform public.notify(new.author_id, 'review_reply', v_name || ' respondeu sua avaliação',
      new.reply, '#/profissional/' || new.worker_id || '?aba=avaliacoes');
  end if;
  return null;
end $$;
drop trigger if exists reviews_notify_trg on public.reviews;
create trigger reviews_notify_trg after insert or update on public.reviews
  for each row execute function public.reviews_notify();

-- ---------- Publicações ----------
create or replace function public.posts_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p text;
begin
  new.body := trim(coalesce(new.body, ''));
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid;
    new.created_at := now();
    if not (public.owns_worker(new.worker_id) and public.worker_is_public(new.worker_id)) then
      raise exception 'Só profissionais aprovados podem publicar.' using errcode = 'P0001';
    end if;
    foreach p in array new.photos loop
      if p is null or p not like v_uid::text || '/%' or char_length(p) > 300 then
        raise exception 'Foto inválida.' using errcode = 'P0001';
      end if;
    end loop;
    if (select count(*) from public.posts where worker_id = new.worker_id and created_at > now() - interval '1 day') >= 20 then
      raise exception 'Limite de 20 publicações por dia.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists posts_guard_trg on public.posts;
create trigger posts_guard_trg before insert on public.posts
  for each row execute function public.posts_guard();

create or replace function public.posts_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text; f record;
begin
  select full_name into v_name from public.workers where id = new.worker_id;
  for f in select follower_id from public.follows where worker_id = new.worker_id limit 5000 loop
    perform public.notify(f.follower_id, 'post', v_name || ' fez uma nova publicação',
      left(coalesce(nullif(new.body, ''), 'Nova foto'), 140), '#/post/' || new.id);
  end loop;
  return null;
end $$;
drop trigger if exists posts_notify_trg on public.posts;
create trigger posts_notify_trg after insert on public.posts
  for each row execute function public.posts_notify();

create or replace function public.post_is_public(p_post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.posts p join public.workers w on w.id = p.worker_id
                 where p.id = p_post and w.status = 'approved');
$$;

create or replace function public.post_author(p_post uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select author_id from public.posts where id = p_post;
$$;

create or replace function public.likes_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select name into v_name from public.person(new.user_id);
  perform public.notify(public.post_author(new.post_id), 'like', v_name || ' curtiu sua publicação', null, '#/post/' || new.post_id);
  return null;
end $$;
drop trigger if exists likes_notify_trg on public.post_likes;
create trigger likes_notify_trg after insert on public.post_likes
  for each row execute function public.likes_notify();

create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  new.body := trim(new.body);
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid; new.created_at := now();
    if not public.has_name(v_uid) then
      raise exception 'Informe seu nome antes de comentar.' using errcode = 'P0001';
    end if;
    if (select count(*) from public.post_comments where author_id = v_uid and created_at > now() - interval '1 minute') >= 10 then
      raise exception 'Muitos comentários seguidos. Espere um pouco.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists comments_guard_trg on public.post_comments;
create trigger comments_guard_trg before insert on public.post_comments
  for each row execute function public.comments_guard();

create or replace function public.comments_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select name into v_name from public.person(new.author_id);
  perform public.notify(public.post_author(new.post_id), 'comment', v_name || ' comentou sua publicação', new.body, '#/post/' || new.post_id);
  return null;
end $$;
drop trigger if exists comments_notify_trg on public.post_comments;
create trigger comments_notify_trg after insert on public.post_comments
  for each row execute function public.comments_notify();

-- ---------- Seguir ----------
create or replace function public.follows_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select name into v_name from public.person(new.follower_id);
  perform public.notify(public.worker_owner(new.worker_id), 'follow', v_name || ' começou a seguir você', null, '#/minha-conta');
  return null;
end $$;
drop trigger if exists follows_notify_trg on public.follows;
create trigger follows_notify_trg after insert on public.follows
  for each row execute function public.follows_notify();

-- ---------- Chat ----------
create or replace function public.is_participant(p_conv uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversations c
                 where c.id = p_conv and (c.client_id = auth.uid() or public.owns_worker(c.worker_id)));
$$;

-- Abre (ou reaproveita) a conversa com um profissional. Devolve o id.
create or replace function public.start_conversation(p_worker uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Entre na sua conta para mandar mensagem.' using errcode = '42501'; end if;
  if not public.worker_is_public(p_worker) then raise exception 'Profissional não encontrado.' using errcode = 'P0001'; end if;
  if public.owns_worker(p_worker) then raise exception 'Este é o seu próprio perfil.' using errcode = 'P0001'; end if;
  if not public.has_name(v_uid) then raise exception 'Informe seu nome antes de mandar mensagem.' using errcode = 'P0001'; end if;
  insert into public.conversations (client_id, worker_id) values (v_uid, p_worker)
  on conflict (client_id, worker_id) do nothing;
  select id into v_id from public.conversations where client_id = v_uid and worker_id = p_worker;
  return v_id;
end $$;

create or replace function public.messages_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  new.body := trim(new.body);
  if v_uid is not null then
    new.sender_id := v_uid; new.created_at := now(); new.read_at := null;
    if not public.is_participant(new.conversation_id) then
      raise exception 'Conversa não encontrada.' using errcode = '42501';
    end if;
    if (select count(*) from public.messages where sender_id = v_uid and created_at > now() - interval '1 minute') >= 30 then
      raise exception 'Muitas mensagens seguidas. Espere um pouco.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists messages_guard_trg on public.messages;
create trigger messages_guard_trg before insert on public.messages
  for each row execute function public.messages_guard();

create or replace function public.messages_after()
returns trigger language plpgsql security definer set search_path = public as $$
declare c record; v_to uuid; v_name text;
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id returning * into c;
  v_to := case when new.sender_id = c.client_id then public.worker_owner(c.worker_id) else c.client_id end;
  select name into v_name from public.person(new.sender_id);
  -- não acumula 1 aviso por mensagem: só avisa se não houver aviso de mensagem não lido desta conversa
  if not exists (select 1 from public.notifications
                 where user_id = v_to and type = 'message' and read_at is null
                   and link = '#/mensagens/' || new.conversation_id) then
    perform public.notify(v_to, 'message', 'Nova mensagem de ' || v_name, left(new.body, 140), '#/mensagens/' || new.conversation_id);
  end if;
  return null;
end $$;
drop trigger if exists messages_after_trg on public.messages;
create trigger messages_after_trg after insert on public.messages
  for each row execute function public.messages_after();

-- Lista de conversas de quem está logado (como cliente e como profissional)
create or replace function public.my_conversations()
returns table (id uuid, worker_id uuid, i_am_worker boolean, other_name text, other_photo text,
               last_body text, last_at timestamptz, last_from_me boolean, unread int)
language sql stable security definer set search_path = public as $$
  select c.id, c.worker_id,
         (c.client_id <> auth.uid()) as i_am_worker,
         case when c.client_id = auth.uid() then w.full_name else (select name from public.person(c.client_id)) end,
         case when c.client_id = auth.uid() then w.photo_path else (select photo_path from public.person(c.client_id)) end,
         m.body, coalesce(m.created_at, c.created_at), (m.sender_id = auth.uid()),
         (select count(*)::int from public.messages x where x.conversation_id = c.id and x.sender_id <> auth.uid() and x.read_at is null)
  from public.conversations c
  join public.workers w on w.id = c.worker_id
  left join lateral (select body, created_at, sender_id from public.messages
                     where conversation_id = c.id order by created_at desc limit 1) m on true
  where c.client_id = auth.uid() or w.user_id = auth.uid()
  order by c.last_message_at desc
  limit 200;
$$;

-- Dados de uma conversa (para o cabeçalho do chat)
create or replace function public.conversation_info(p_conv uuid)
returns table (id uuid, worker_id uuid, i_am_worker boolean, other_name text, other_photo text, whatsapp text)
language sql stable security definer set search_path = public as $$
  select c.id, c.worker_id, (c.client_id <> auth.uid()),
         case when c.client_id = auth.uid() then w.full_name else (select name from public.person(c.client_id)) end,
         case when c.client_id = auth.uid() then w.photo_path else (select photo_path from public.person(c.client_id)) end,
         case when c.client_id = auth.uid() and w.status = 'approved' then w.whatsapp end
  from public.conversations c join public.workers w on w.id = c.worker_id
  where c.id = p_conv and (c.client_id = auth.uid() or w.user_id = auth.uid());
$$;

create or replace function public.mark_conversation_read(p_conv uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_participant(p_conv) then return; end if;
  update public.messages set read_at = now()
   where conversation_id = p_conv and sender_id <> auth.uid() and read_at is null;
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and link = '#/mensagens/' || p_conv;
end $$;

-- ---------- Contadores do cabeçalho ----------
create or replace function public.my_badges()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'notifications', (select count(*) from public.notifications where user_id = auth.uid() and read_at is null and type <> 'message'),
    'messages', (select count(*) from public.messages m join public.conversations c on c.id = m.conversation_id
                  join public.workers w on w.id = c.worker_id
                 where (c.client_id = auth.uid() or w.user_id = auth.uid())
                   and m.sender_id <> auth.uid() and m.read_at is null));
$$;

create or replace function public.mark_notifications_read()
returns void language sql security definer set search_path = public as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null and type <> 'message';
$$;

-- ---------- Avisos no celular (Web Push) ----------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Não autenticado.' using errcode = '42501'; end if;
  insert into public.web_push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  -- no máximo 10 aparelhos por pessoa
  delete from public.web_push_subscriptions where user_id = auth.uid() and id not in (
    select id from public.web_push_subscriptions where user_id = auth.uid() order by created_at desc limit 10);
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.web_push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- ---------- Profissional aprovado / não aprovado: avisa o dono ----------
create or replace function public.workers_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.notify(new.user_id, 'approved', 'Seu perfil foi aprovado!', 'Agora todo mundo pode encontrar você no Conecta Manaus.', '#/profissional/' || new.id);
    elsif new.status = 'rejected' then
      perform public.notify(new.user_id, 'rejected', 'Seu cadastro não foi aprovado', coalesce(new.rejection_reason, 'Corrija as informações e envie de novo.'), '#/minha-conta');
    end if;
  end if;
  if new.vip_until is distinct from old.vip_until and new.vip_until > now() then
    perform public.notify(new.user_id, 'vip', 'Seu VIP está ativo!', 'Seu perfil aparece primeiro até ' || to_char(new.vip_until at time zone 'America/Manaus', 'DD/MM/YYYY') || '.', '#/vip');
  end if;
  return null;
end $$;
drop trigger if exists workers_notify_trg on public.workers;
create trigger workers_notify_trg after update on public.workers
  for each row execute function public.workers_notify();

-- Configuração do envio de avisos (lida pela Edge Function enviar-push com service role)
create or replace function public.get_push_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from private.settings
  where key in ('push_secret', 'vapid_public', 'vapid_private', 'vapid_subject', 'backup_secret');
$$;

-- ---------- VIP: confirmação de pagamento (só a Edge Function chama, com service role) ----------
create or replace function public.vip_mark_paid(p_ref uuid, p_mp_payment_id text, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v record; v_until timestamptz;
begin
  select * into v from public.vip_payments where id = p_ref for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'pagamento desconhecido'); end if;
  if v.status = 'paid' then return jsonb_build_object('ok', true, 'already', true); end if;
  if p_amount is null or p_amount + 0.009 < v.amount then
    return jsonb_build_object('ok', false, 'error', 'valor menor que o do plano');
  end if;
  if exists (select 1 from public.vip_payments where mp_payment_id = p_mp_payment_id and id <> p_ref) then
    return jsonb_build_object('ok', false, 'error', 'pagamento já usado');
  end if;
  update public.vip_payments set status = 'paid', paid_at = now(), mp_payment_id = p_mp_payment_id where id = p_ref;
  if v.worker_id is not null then
    update public.workers set vip_until = greatest(coalesce(vip_until, now()), now()) + make_interval(days => v.days)
     where id = v.worker_id returning vip_until into v_until;
  end if;
  return jsonb_build_object('ok', true, 'vip_until', v_until);
end $$;

-- ---------- VIEWS PÚBLICAS (rodam como dono; escondem bloqueados e suspensos) ----------
create or replace view public.reviews_public as
select r.id, r.worker_id, r.rating, r.comment, r.reply, r.reply_at, r.created_at, r.updated_at,
       coalesce(aw.full_name, pr.display_name, 'Usuário') as author_name,
       aw.photo_path as author_photo, aw.id as author_worker_id,
       (r.author_id = auth.uid()) as is_mine
from public.reviews r
join public.workers w on w.id = r.worker_id and w.status = 'approved'
left join public.workers aw on aw.user_id = r.author_id and aw.status = 'approved'
left join public.profiles pr on pr.user_id = r.author_id
where not exists (select 1 from public.banned_users b where b.user_id = r.author_id)
  and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = r.author_id);

create or replace view public.posts_public as
select po.id, po.worker_id, po.body, po.photos, po.created_at,
       w.full_name as worker_name, w.photo_path as worker_photo, w.profession as worker_profession,
       w.community as worker_community, coalesce(w.vip_until > now(), false) as worker_vip,
       (select count(*)::int from public.post_likes l where l.post_id = po.id) as likes_count,
       (select count(*)::int from public.post_comments c where c.post_id = po.id) as comments_count,
       exists (select 1 from public.post_likes l where l.post_id = po.id and l.user_id = auth.uid()) as liked_by_me,
       (po.author_id = auth.uid()) as is_mine,
       exists (select 1 from public.follows f where f.worker_id = po.worker_id and f.follower_id = auth.uid()) as following_author,
       po.views as views_count,
       -- VIP em destaque: publicações de profissionais VIP dos últimos 7 dias vêm primeiro
       (coalesce(w.vip_until > now(), false) and po.created_at > now() - interval '7 days') as vip_boost
from public.posts po
join public.workers w on w.id = po.worker_id and w.status = 'approved'
where not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = po.author_id);

create or replace view public.post_comments_public as
select c.id, c.post_id, c.body, c.created_at,
       coalesce(aw.full_name, pr.display_name, 'Usuário') as author_name,
       aw.photo_path as author_photo, aw.id as author_worker_id,
       (c.author_id = auth.uid()) as is_mine,
       (c.author_id = auth.uid() or po.author_id = auth.uid() or public.is_admin()) as can_delete
from public.post_comments c
join public.posts po on po.id = c.post_id
join public.workers w on w.id = po.worker_id and w.status = 'approved'
left join public.workers aw on aw.user_id = c.author_id and aw.status = 'approved'
left join public.profiles pr on pr.user_id = c.author_id
where not exists (select 1 from public.banned_users b where b.user_id = c.author_id)
  and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = c.author_id);

-- ---------- Estatísticas do administrador: VIP ----------
create or replace function public.admin_vip_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_vip_stats') then return null; end if;
  return jsonb_build_object(
    'vip_active', (select count(*) from public.workers where vip_until > now()),
    'paid_30d', (select coalesce(sum(amount), 0) from public.vip_payments where status = 'paid' and paid_at > now() - interval '30 days'),
    'paid_total', (select coalesce(sum(amount), 0) from public.vip_payments where status = 'paid'),
    'recent', coalesce((select jsonb_agg(x) from (
       select vp.plan, vp.amount, vp.status, vp.created_at, vp.paid_at, w.full_name
         from public.vip_payments vp left join public.workers w on w.id = vp.worker_id
        order by vp.created_at desc limit 20) x), '[]'));
end $$;

-- ---------- RLS das tabelas novas ----------
alter table public.profiles               enable row level security;
alter table public.reviews                enable row level security;
alter table public.posts                  enable row level security;
alter table public.post_likes             enable row level security;
alter table public.post_comments          enable row level security;
alter table public.follows                enable row level security;
alter table public.conversations          enable row level security;
alter table public.messages               enable row level security;
alter table public.notifications          enable row level security;
alter table public.web_push_subscriptions enable row level security;
alter table public.vip_plans              enable row level security;
alter table public.vip_payments           enable row level security;
alter table private.settings              enable row level security;

revoke all on public.profiles, public.reviews, public.posts, public.post_likes, public.post_comments,
              public.follows, public.conversations, public.messages, public.notifications,
              public.web_push_subscriptions, public.vip_plans, public.vip_payments,
              public.reviews_public, public.posts_public, public.post_comments_public
  from anon, authenticated;
revoke all on schema private from public, anon, authenticated;
revoke all on private.settings from public, anon, authenticated;

-- funções internas / de gatilho: ninguém chama pela API
revoke all on function public.person(uuid), public.has_name(uuid), public.worker_owner(uuid),
  public.notify(uuid, text, text, text, text), public.reviews_guard(), public.reviews_notify(),
  public.posts_guard(), public.posts_notify(), public.post_is_public(uuid), public.post_author(uuid),
  public.likes_notify(), public.comments_guard(), public.comments_notify(), public.follows_notify(),
  public.is_participant(uuid), public.messages_guard(), public.messages_after(), public.workers_notify(),
  public.vip_mark_paid(uuid, text, numeric), public.start_conversation(uuid), public.my_conversations(),
  public.conversation_info(uuid), public.mark_conversation_read(uuid), public.my_badges(),
  public.mark_notifications_read(), public.save_push_subscription(text, text, text),
  public.remove_push_subscription(text), public.admin_vip_stats(), public.get_push_config()
  from public, anon, authenticated;

grant execute on function public.start_conversation(uuid), public.my_conversations(), public.conversation_info(uuid),
  public.mark_conversation_read(uuid), public.my_badges(), public.mark_notifications_read(),
  public.save_push_subscription(text, text, text), public.remove_push_subscription(text),
  public.admin_vip_stats()
  to authenticated;
-- usadas nas regras RLS (só devolvem verdadeiro/falso)
grant execute on function public.post_is_public(uuid), public.is_participant(uuid) to authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.vip_mark_paid(uuid, text, numeric) to service_role';
    execute 'grant execute on function public.get_push_config() to service_role';
    execute 'grant usage on schema private to service_role';
  end if;
end $$;

grant select on public.reviews_public, public.posts_public, public.post_comments_public, public.vip_plans to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.reviews to authenticated;
grant select, insert, delete on public.posts to authenticated;
grant select, insert, delete on public.post_likes to authenticated;
grant select, insert, delete on public.post_comments to authenticated;
grant select, insert, delete on public.follows to authenticated;
grant select on public.conversations to authenticated;
grant select, insert on public.messages to authenticated;
grant select, delete on public.notifications to authenticated;
grant select on public.vip_payments to authenticated;
grant insert, update, delete on public.vip_plans to authenticated;

-- profiles: cada um só mexe no seu
drop policy if exists profiles_own on public.profiles;
create policy profiles_own on public.profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- reviews (tabela): autor, profissional avaliado e admin. Público lê pela view.
drop policy if exists reviews_select on public.reviews;
drop policy if exists reviews_insert on public.reviews;
drop policy if exists reviews_update on public.reviews;
drop policy if exists reviews_delete on public.reviews;
create policy reviews_select on public.reviews for select to authenticated
  using (author_id = auth.uid() or public.owns_worker(worker_id) or public.is_admin());
create policy reviews_insert on public.reviews for insert to authenticated
  with check (author_id = auth.uid() or public.is_admin());
create policy reviews_update on public.reviews for update to authenticated
  using (author_id = auth.uid() or public.owns_worker(worker_id) or public.is_admin())
  with check (author_id = auth.uid() or public.owns_worker(worker_id) or public.is_admin());
create policy reviews_delete on public.reviews for delete to authenticated
  using (author_id = auth.uid() or public.is_admin());

-- posts
drop policy if exists posts_select on public.posts;
drop policy if exists posts_insert on public.posts;
drop policy if exists posts_delete on public.posts;
create policy posts_select on public.posts for select to authenticated
  using (author_id = auth.uid() or public.is_admin());
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = auth.uid() and public.owns_worker(worker_id));
create policy posts_delete on public.posts for delete to authenticated
  using (author_id = auth.uid() or public.is_admin());

-- curtidas
drop policy if exists likes_select on public.post_likes;
drop policy if exists likes_insert on public.post_likes;
drop policy if exists likes_delete on public.post_likes;
create policy likes_select on public.post_likes for select to authenticated using (user_id = auth.uid());
create policy likes_insert on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and public.post_is_public(post_id));
create policy likes_delete on public.post_likes for delete to authenticated using (user_id = auth.uid());

-- comentários
drop policy if exists comments_select on public.post_comments;
drop policy if exists comments_insert on public.post_comments;
drop policy if exists comments_delete on public.post_comments;
create policy comments_select on public.post_comments for select to authenticated
  using (author_id = auth.uid() or public.is_admin()
         or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));
create policy comments_insert on public.post_comments for insert to authenticated
  with check (author_id = auth.uid() and public.post_is_public(post_id));
create policy comments_delete on public.post_comments for delete to authenticated
  using (author_id = auth.uid() or public.is_admin()
         or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));

-- seguir
drop policy if exists follows_select on public.follows;
drop policy if exists follows_insert on public.follows;
drop policy if exists follows_delete on public.follows;
create policy follows_select on public.follows for select to authenticated using (follower_id = auth.uid());
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = auth.uid() and public.worker_is_public(worker_id) and not public.owns_worker(worker_id));
create policy follows_delete on public.follows for delete to authenticated using (follower_id = auth.uid());

-- conversas e mensagens: só os dois participantes
drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations for select to authenticated
  using (client_id = auth.uid() or public.owns_worker(worker_id));
drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (public.is_participant(conversation_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_participant(conversation_id));

-- notificações: só as próprias
drop policy if exists notifications_select on public.notifications;
drop policy if exists notifications_delete on public.notifications;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = auth.uid());

-- web push: nada direto pela API (só pelas funções acima)

-- planos VIP: todos leem os ativos; admin edita
drop policy if exists vip_plans_read  on public.vip_plans;
drop policy if exists vip_plans_admin on public.vip_plans;
create policy vip_plans_read on public.vip_plans for select using (active or public.is_admin());
create policy vip_plans_admin on public.vip_plans for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- pagamentos: dono vê os seus; admin vê todos; ninguém grava pela API
drop policy if exists vip_payments_select on public.vip_payments;
create policy vip_payments_select on public.vip_payments for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ---------- Tempo real (chat e sininho) ----------
do $$ begin
  if exists (select from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages') then
      execute 'alter publication supabase_realtime add table public.messages';
    end if;
    if not exists (select from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
      execute 'alter publication supabase_realtime add table public.notifications';
    end if;
  end if;
end $$;

-- ---------- pg_net (envio assíncrono dos avisos) ----------
do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net indisponível: avisos no celular desativados (o sininho funciona normalmente).';
end $$;

-- ---------- Planos VIP iniciais ----------
insert into public.vip_plans (code, name, price, days) values
  ('mensal', 'VIP Mensal', 14.90, 30),
  ('anual',  'VIP Anual', 149.00, 365)
on conflict (code) do nothing;

-- =====================================================================
-- 11. TERMOS DE USO, DENÚNCIA DE CONTEÚDO, BLOQUEIO E SUSPENSÃO (Play Store)
-- =====================================================================
create or replace function public.is_banned(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.banned_users where user_id = p_user);
$$;

create or replace function public.blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks
                 where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

-- Regras para publicar qualquer conteúdo (avaliação, post, comentário, mensagem)
create or replace function public.assert_can_interact(p_user uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_user is null or public.is_admin() then return; end if;
  if public.is_banned(p_user) then
    raise exception 'Sua conta foi suspensa por violar os Termos de Uso.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.terms_acceptance where user_id = p_user) then
    raise exception 'Aceite os Termos de Uso para continuar.' using errcode = 'P0001';
  end if;
end $$;

-- Quem escreveu um conteúdo (e um trecho dele, para a moderação)
create or replace function public.content_author(p_type text, p_id uuid, out author uuid, out snap text)
language plpgsql stable security definer set search_path = public as $$
declare c record;
begin
  if p_type = 'post' then
    select author_id, left(body || coalesce(' [fotos: ' || array_to_string(photos, ', ') || ']', ''), 2000) into author, snap from public.posts where id = p_id;
  elsif p_type = 'comment' then
    select author_id, body into author, snap from public.post_comments where id = p_id;
  elsif p_type = 'review' then
    select author_id, rating || ' estrela(s): ' || coalesce(comment, '') into author, snap from public.reviews where id = p_id;
  elsif p_type = 'conversation' then
    select * into c from public.conversations where id = p_id;
    if found then
      author := case when c.client_id = auth.uid() then public.worker_owner(c.worker_id) else c.client_id end;
      select left(string_agg(to_char(m.created_at at time zone 'America/Manaus', 'DD/MM HH24:MI') || ' — ' || m.body, E'\n' order by m.created_at), 2000)
        into snap from (select * from public.messages where conversation_id = p_id and sender_id = author order by created_at desc limit 15) m;
    end if;
  elsif p_type = 'worker' then
    select user_id, full_name into author, snap from public.workers where id = p_id;
  end if;
end $$;

-- Denunciar conteúdo (qualquer pessoa logada)
create or replace function public.report_content(p_type text, p_id uuid, p_reason text, p_details text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_author uuid; v_snap text; a record;
begin
  if v_uid is null then raise exception 'Entre na sua conta para denunciar.' using errcode = '42501'; end if;
  if p_type not in ('post','comment','review','conversation') then raise exception 'Tipo inválido.' using errcode = 'P0001'; end if;
  if p_type = 'conversation' and not public.is_participant(p_id) then raise exception 'Conversa não encontrada.' using errcode = '42501'; end if;
  select author, snap into v_author, v_snap from public.content_author(p_type, p_id);
  if v_author is null then raise exception 'Conteúdo não encontrado.' using errcode = 'P0001'; end if;
  if v_author = v_uid then raise exception 'Você não pode denunciar o seu próprio conteúdo.' using errcode = 'P0001'; end if;
  if (select count(*) from public.content_reports where reporter_id = v_uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Muitas denúncias hoje. Tente amanhã.' using errcode = 'P0001';
  end if;
  insert into public.content_reports (target_type, target_id, target_user_id, reporter_id, reason, details, snapshot)
  values (p_type, p_id, v_author, v_uid, p_reason, nullif(left(trim(p_details), 500), ''), v_snap);
  for a in select user_id from public.admins loop
    perform public.notify(a.user_id, 'report', 'Nova denúncia de conteúdo', 'Abra o painel para analisar.', '#/admin/denuncias');
  end loop;
end $$;

-- Bloquear quem escreveu um conteúdo (ou o profissional / a outra pessoa da conversa)
create or replace function public.block_author(p_type text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_author uuid;
begin
  if v_uid is null then raise exception 'Entre na sua conta para bloquear.' using errcode = '42501'; end if;
  if p_type not in ('post','comment','review','conversation','worker') then raise exception 'Tipo inválido.' using errcode = 'P0001'; end if;
  if p_type = 'conversation' and not public.is_participant(p_id) then raise exception 'Conversa não encontrada.' using errcode = '42501'; end if;
  select author into v_author from public.content_author(p_type, p_id);
  if v_author is null then raise exception 'Pessoa não encontrada.' using errcode = 'P0001'; end if;
  if v_author = v_uid then raise exception 'Você não pode bloquear a si mesmo.' using errcode = 'P0001'; end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (v_uid, v_author) on conflict do nothing;
  delete from public.follows f using public.workers w
   where w.id = f.worker_id and ((f.follower_id = v_uid and w.user_id = v_author) or (f.follower_id = v_author and w.user_id = v_uid));
end $$;

create or replace function public.my_blocks()
returns table (blocked_id uuid, name text, photo_path text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.blocked_id, p.name, p.photo_path, b.created_at
  from public.user_blocks b cross join lateral public.person(b.blocked_id) p
  where b.blocker_id = auth.uid() order by b.created_at desc;
$$;

create or replace function public.unblock(p_user uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.user_blocks where blocker_id = auth.uid() and blocked_id = p_user;
$$;

-- Situação da conta (para o app saber se precisa pedir o aceite)
create or replace function public.my_standing()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'terms_version', (select version from public.terms_acceptance where user_id = auth.uid()),
    'banned', public.is_banned(auth.uid()));
$$;

-- Admin: suspender/reativar quem foi denunciado (pela denúncia, sem expor ids)
create or replace function public.admin_ban_from_report(p_report uuid, p_ban boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not public.admin_guard('admin_ban_from_report') then return; end if;
  select target_user_id into v_user from public.content_reports where id = p_report;
  if v_user is null then raise exception 'Denúncia sem autor.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.admins where user_id = v_user) then raise exception 'Não é possível suspender um administrador.' using errcode = 'P0001'; end if;
  if p_ban then
    insert into public.banned_users (user_id, reason) values (v_user, left(p_reason, 300)) on conflict (user_id) do update set reason = excluded.reason;
    update public.workers set status = 'rejected', rejection_reason = 'Conta suspensa por violar os Termos de Uso.' where user_id = v_user;
  else
    delete from public.banned_users where user_id = v_user;
  end if;
  update public.content_reports set status = 'resolved' where id = p_report;
end $$;

create or replace function public.admin_content_reports(p_status text default 'open')
returns table (id uuid, target_type text, target_id uuid, reason text, details text, snapshot text, status text, created_at timestamptz,
               author_name text, author_worker_id uuid, author_banned boolean, reporter_name text, post_id uuid, worker_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_content_reports') then return; end if;
  return query
  select r.id, r.target_type, r.target_id, r.reason, r.details, r.snapshot, r.status, r.created_at,
         (select pa.name from public.person(r.target_user_id) pa), (select pb.worker_id from public.person(r.target_user_id) pb),
         public.is_banned(r.target_user_id), (select pc.name from public.person(r.reporter_id) pc),
         case r.target_type when 'post' then r.target_id when 'comment' then (select pcm.post_id from public.post_comments pcm where pcm.id = r.target_id) end,
         case when r.target_type = 'review' then (select rv.worker_id from public.reviews rv where rv.id = r.target_id) end
  from public.content_reports r
  where p_status is null or r.status = p_status
  order by r.created_at desc limit 200;
end $$;

-- ---------- Regras aplicadas nos gatilhos já existentes ----------
create or replace function public.reviews_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_admin boolean := public.is_admin(); v_uid uuid := auth.uid();
begin
  new.comment := nullif(trim(new.comment), '');
  new.reply   := nullif(trim(new.reply), '');
  if tg_op = 'INSERT' then
    if v_uid is not null and not v_admin then
      new.author_id := v_uid;
      new.reply := null; new.reply_at := null;
      if not public.worker_is_public(new.worker_id) then
        raise exception 'Profissional não encontrado.' using errcode = 'P0001';
      end if;
      if public.owns_worker(new.worker_id) then
        raise exception 'Você não pode avaliar o seu próprio perfil.' using errcode = 'P0001';
      end if;
      if not public.has_name(v_uid) then
        raise exception 'Informe seu nome antes de avaliar.' using errcode = 'P0001';
      end if;
      perform public.assert_can_interact(v_uid);
    end if;
    return new;
  end if;
  new.updated_at := now();
  if v_uid is not null and not v_admin then
    perform public.assert_can_interact(v_uid);
    new.worker_id := old.worker_id; new.author_id := old.author_id; new.created_at := old.created_at;
    if v_uid = old.author_id then
      new.reply := old.reply; new.reply_at := old.reply_at;
    elsif public.owns_worker(old.worker_id) then
      new.rating := old.rating; new.comment := old.comment;
      new.reply_at := case when new.reply is distinct from old.reply then now() else old.reply_at end;
    else
      raise exception 'Sem permissão.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function public.posts_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p text;
begin
  new.body := trim(coalesce(new.body, ''));
  if tg_op = 'INSERT' and not public.is_admin() then new.views := 0; end if;
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid;
    new.created_at := now();
    if not (public.owns_worker(new.worker_id) and public.worker_is_public(new.worker_id)) then
      raise exception 'Só profissionais aprovados podem publicar.' using errcode = 'P0001';
    end if;
    perform public.assert_can_interact(v_uid);
    foreach p in array new.photos loop
      if p is null or p not like v_uid::text || '/%' or char_length(p) > 300 then
        raise exception 'Foto inválida.' using errcode = 'P0001';
      end if;
    end loop;
    if (select count(*) from public.posts where worker_id = new.worker_id and created_at > now() - interval '1 day') >= 20 then
      raise exception 'Limite de 20 publicações por dia.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create or replace function public.comments_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  new.body := trim(new.body);
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid; new.created_at := now();
    if not public.has_name(v_uid) then
      raise exception 'Informe seu nome antes de comentar.' using errcode = 'P0001';
    end if;
    perform public.assert_can_interact(v_uid);
    if public.blocked_between(v_uid, public.post_author(new.post_id)) then
      raise exception 'Não é possível comentar nesta publicação.' using errcode = 'P0001';
    end if;
    if (select count(*) from public.post_comments where author_id = v_uid and created_at > now() - interval '1 minute') >= 10 then
      raise exception 'Muitos comentários seguidos. Espere um pouco.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create or replace function public.start_conversation(p_worker uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Entre na sua conta para mandar mensagem.' using errcode = '42501'; end if;
  if not public.worker_is_public(p_worker) then raise exception 'Profissional não encontrado.' using errcode = 'P0001'; end if;
  if public.owns_worker(p_worker) then raise exception 'Este é o seu próprio perfil.' using errcode = 'P0001'; end if;
  if not public.has_name(v_uid) then raise exception 'Informe seu nome antes de mandar mensagem.' using errcode = 'P0001'; end if;
  perform public.assert_can_interact(v_uid);
  if public.blocked_between(v_uid, public.worker_owner(p_worker)) then
    raise exception 'Não é possível conversar com esta pessoa.' using errcode = 'P0001';
  end if;
  insert into public.conversations (client_id, worker_id) values (v_uid, p_worker)
  on conflict (client_id, worker_id) do nothing;
  select id into v_id from public.conversations where client_id = v_uid and worker_id = p_worker;
  return v_id;
end $$;

create or replace function public.messages_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); c record; v_other uuid;
begin
  new.body := trim(new.body);
  if v_uid is not null then
    new.sender_id := v_uid; new.created_at := now(); new.read_at := null;
    if not public.is_participant(new.conversation_id) then
      raise exception 'Conversa não encontrada.' using errcode = '42501';
    end if;
    perform public.assert_can_interact(v_uid);
    select * into c from public.conversations where id = new.conversation_id;
    v_other := case when c.client_id = v_uid then public.worker_owner(c.worker_id) else c.client_id end;
    if public.blocked_between(v_uid, v_other) then
      raise exception 'Não é possível enviar mensagem para esta pessoa.' using errcode = 'P0001';
    end if;
    if (select count(*) from public.messages where sender_id = v_uid and created_at > now() - interval '1 minute') >= 30 then
      raise exception 'Muitas mensagens seguidas. Espere um pouco.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- Seguir também respeita bloqueio e suspensão
drop policy if exists follows_insert on public.follows;
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = auth.uid() and public.worker_is_public(worker_id) and not public.owns_worker(worker_id)
              and not public.is_banned(auth.uid()) and not public.blocked_between(auth.uid(), public.worker_owner(worker_id)));

-- ---------- RLS / permissões ----------
alter table public.terms_acceptance enable row level security;
alter table public.banned_users     enable row level security;
alter table public.user_blocks      enable row level security;
alter table public.content_reports  enable row level security;
revoke all on public.terms_acceptance, public.banned_users, public.user_blocks, public.content_reports from anon, authenticated;
grant select, insert, update on public.terms_acceptance to authenticated;
grant select on public.user_blocks to authenticated;
grant select, insert, delete on public.banned_users to authenticated;
grant select, update on public.content_reports to authenticated;

drop policy if exists terms_own on public.terms_acceptance;
create policy terms_own on public.terms_acceptance for all to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid());
drop policy if exists blocks_own on public.user_blocks;
create policy blocks_own on public.user_blocks for select to authenticated using (blocker_id = auth.uid());
drop policy if exists banned_admin on public.banned_users;
create policy banned_admin on public.banned_users for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists content_reports_admin on public.content_reports;
create policy content_reports_admin on public.content_reports for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on function public.is_banned(uuid), public.blocked_between(uuid, uuid), public.assert_can_interact(uuid),
  public.content_author(text, uuid), public.report_content(text, uuid, text, text), public.block_author(text, uuid),
  public.my_blocks(), public.unblock(uuid), public.my_standing(), public.admin_ban_from_report(uuid, boolean, text),
  public.admin_content_reports(text)
  from public, anon, authenticated;
grant execute on function public.report_content(text, uuid, text, text), public.block_author(text, uuid), public.my_blocks(),
  public.unblock(uuid), public.my_standing(), public.admin_ban_from_report(uuid, boolean, text), public.admin_content_reports(text)
  to authenticated;
-- usadas na regra de "seguir"
grant execute on function public.is_banned(uuid), public.blocked_between(uuid, uuid) to authenticated;
-- worker_owner é usada na regra de seguir
grant execute on function public.worker_owner(uuid) to authenticated;

-- =====================================================================
-- 12. LINHA DO TEMPO: visualizações das publicações
-- =====================================================================
-- (a coluna é criada antes da view, no começo do arquivo)
create or replace function public.view_posts(p_ids uuid[])
returns void language sql security definer set search_path = public as $$
  update public.posts set views = views + 1
  where id = any (p_ids[1:30]);
$$;
revoke all on function public.view_posts(uuid[]) from public, anon, authenticated;
grant execute on function public.view_posts(uuid[]) to anon, authenticated;
create index if not exists posts_views_idx on public.posts (views desc, created_at desc);

-- Ordem "Aleatórias": mistura as publicações (a mesma mistura enquanto a pessoa rola a página,
-- graças à "semente"), dando mais chance às recentes. VIPs dos últimos 7 dias continuam no topo.
create or replace function public.feed_random(p_seed text, p_limit int default 15, p_offset int default 0, p_workers uuid[] default null)
returns setof public.posts_public
language sql stable set search_path = public as $$
  select * from public.posts_public p
  where p_workers is null or p.worker_id = any (p_workers)
  order by p.vip_boost desc,
           (('x' || substr(md5(p.id::text || coalesce(p_seed, '')), 1, 8))::bit(32)::bigint / 4294967295.0)
             + exp(-extract(epoch from (now() - p.created_at)) / 604800.0) desc,
           p.created_at desc
  limit least(greatest(coalesce(p_limit, 15), 1), 50) offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.feed_random(text, int, int, uuid[]) from public, anon, authenticated;
grant execute on function public.feed_random(text, int, int, uuid[]) to anon, authenticated;

-- =====================================================================
-- 13. APP ADMINISTRATIVO: avisos para o administrador e aviso geral
-- =====================================================================
-- Avisa os administradores quando chega cadastro novo (ou reenviado) para aprovar.
create or replace function public.workers_admin_alert()
returns trigger language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from 'pending') then
    for a in select user_id from public.admins loop
      perform public.notify(a.user_id, 'pending',
        case when tg_op = 'INSERT' then 'Novo cadastro para aprovar' else 'Cadastro reenviado para aprovação' end,
        new.full_name || ' — ' || new.profession || ' (' || new.community || ')', '#/admin/profissionais');
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists workers_admin_alert_trg on public.workers;
create trigger workers_admin_alert_trg after insert or update of status on public.workers
  for each row execute function public.workers_admin_alert();

-- Aviso geral (sininho + celular) para todos, só profissionais ou só clientes.
create or replace function public.admin_broadcast(p_title text, p_body text, p_link text default null, p_audience text default 'todos')
returns int language plpgsql security definer set search_path = public as $$
declare u record; n int := 0;
begin
  if not public.admin_guard('admin_broadcast') then return 0; end if;
  if char_length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Escreva um título.' using errcode = 'P0001'; end if;
  if p_link is not null and p_link !~ '^#/[a-z0-9/?=&_-]*$' then raise exception 'Link inválido.' using errcode = 'P0001'; end if;
  for u in
    select au.id from auth.users au
    where not exists (select 1 from public.banned_users b where b.user_id = au.id)
      and (p_audience = 'todos'
        or (p_audience = 'profissionais' and exists (select 1 from public.workers w where w.user_id = au.id and w.status = 'approved'))
        or (p_audience = 'clientes' and not exists (select 1 from public.workers w where w.user_id = au.id)))
    limit 20000
  loop
    perform public.notify(u.id, 'broadcast', left(trim(p_title), 120), left(trim(p_body), 300), coalesce(p_link, '#/'));
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_overview') then return null; end if;
  return jsonb_build_object(
    'users', (select count(*) from auth.users),
    'clients', (select count(*) from auth.users au where not exists (select 1 from public.workers w where w.user_id = au.id)),
    'posts_7d', (select count(*) from public.posts where created_at > now() - interval '7 days'),
    'reviews_7d', (select count(*) from public.reviews where created_at > now() - interval '7 days'),
    'messages_7d', (select count(*) from public.messages where created_at > now() - interval '7 days'),
    'pending', (select count(*) from public.workers where status = 'pending'),
    'reports_open', (select count(*) from public.reports where status = 'open') + (select count(*) from public.content_reports where status = 'open'),
    'push_devices', (select count(*) from public.web_push_subscriptions),
    'banned', (select count(*) from public.banned_users));
end $$;

create or replace function public.admin_vip_workers()
returns table (id uuid, full_name text, profession text, vip_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_vip_workers') then return; end if;
  return query select w.id, w.full_name, w.profession, w.vip_until from public.workers w
    where w.vip_until > now() order by w.vip_until;
end $$;

revoke all on function public.workers_admin_alert() from public, anon, authenticated;
revoke all on function public.admin_broadcast(text, text, text, text), public.admin_overview(), public.admin_vip_workers() from public, anon, authenticated;
grant execute on function public.admin_broadcast(text, text, text, text), public.admin_overview(), public.admin_vip_workers() to authenticated;

-- =====================================================================
-- 14. SEGURANÇA: verificação em 2 etapas do admin, auditoria, eventos suspeitos
-- =====================================================================
-- Nenhum usuário (logado ou não) pode TRUNCATE/REFERENCES/TRIGGER em tabela nenhuma (TRUNCATE ignora RLS)
do $$ declare t record; begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r','p') loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated, public', t.relname);
  end loop;
  if to_regclass('public.push_subscriptions') is not null then
    execute 'revoke all on public.push_subscriptions from anon';   -- tabela antiga (Firebase)
  end if;
  if to_regproc('public.rls_auto_enable') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

-- Tabelas e funções criadas no futuro NÃO ficam abertas por padrão
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- ---------- Verificação em duas etapas (TOTP) para o administrador ----------
alter table public.admins add column if not exists mfa_required boolean not null default false;

-- Admin de verdade = está na tabela admins E (se ativou 2 etapas) entrou com o código.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a
                 where a.user_id = auth.uid()
                   and (not a.mfa_required or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'));
$$;

-- ---------- Registros (imutáveis: ninguém altera nem apaga pela API, nem o admin) ----------
create table if not exists public.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,                      -- null = sistema / SQL Editor
  action     text not null,
  target     text,
  target_id  text,
  details    jsonb,
  ip         text
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);

create table if not exists public.security_events (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  kind       text not null,
  details    jsonb,
  ip         text
);
create index if not exists security_events_at_idx on public.security_events (at desc);

create or replace function public.request_ip()
returns text language sql stable set search_path = public as $$
  select left(split_part(coalesce(
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'cf-connecting-ip',
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-forwarded-for',
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-real-ip', ''), ',', 1), 60);
$$;

create or replace function public.log_audit(p_action text, p_target text, p_target_id text, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor, action, target, target_id, details, ip)
  values (auth.uid(), p_action, p_target, p_target_id, p_details, nullif(public.request_ip(), ''));
exception when others then raise warning 'audit falhou: %', sqlerrm;
end $$;

-- Evento suspeito: grava e avisa os admins (no máximo 1 aviso por hora)
create or replace function public.log_security(p_kind text, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  insert into public.security_events (user_id, kind, details, ip)
  values (auth.uid(), p_kind, p_details, nullif(public.request_ip(), ''));
  if not exists (select 1 from public.notifications where type = 'security' and created_at > now() - interval '1 hour') then
    for a in select user_id from public.admins loop
      perform public.notify(a.user_id, 'security', 'Alerta de segurança', 'Tentativa suspeita registrada: ' || p_kind || '. Veja em Segurança.', '#/admin/seguranca');
    end loop;
  end if;
exception when others then raise warning 'security log falhou: %', sqlerrm;
end $$;

-- Porta de entrada das funções de administrador: nega SEM erro (para o registro não ser desfeito) e registra.
create or replace function public.admin_guard(p_fn text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return true; end if;
  perform public.log_security('acesso_admin_negado', jsonb_build_object('funcao', p_fn,
    'motivo', case when exists (select 1 from public.admins where user_id = auth.uid()) then 'sem verificação em 2 etapas' else 'não é administrador' end));
  return false;
end $$;

-- Situação de segurança do admin (o app usa para pedir o código de 2 etapas)
create or replace function public.admin_security_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when a.user_id is null then null else jsonb_build_object(
    'mfa_required', a.mfa_required,
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'ok', public.is_admin()) end
  from (select 1) x left join public.admins a on a.user_id = auth.uid();
$$;

-- Liga a exigência de 2 etapas (só funciona já tendo entrado com o código). Para desligar: SQL Editor.
create or replace function public.admin_require_mfa()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    perform public.log_security('acesso_admin_negado', jsonb_build_object('funcao', 'admin_require_mfa')); return;
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Confirme o código do app autenticador primeiro.' using errcode = 'P0001';
  end if;
  update public.admins set mfa_required = true where user_id = auth.uid();
  perform public.log_audit('admin_2etapas_ligada', 'admins', auth.uid()::text, null);
end $$;

-- O app ADM avisa quando foi aberto (registro de acessos administrativos)
create or replace function public.admin_touch(p_agent text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_touch') then return null; end if;
  if not exists (select 1 from public.audit_log where actor = auth.uid() and action = 'admin_acesso' and at > now() - interval '30 minutes') then
    perform public.log_audit('admin_acesso', 'app_admin', null, jsonb_build_object('navegador', left(p_agent, 200)));
  end if;
  return public.admin_security_status();
end $$;

create or replace function public.admin_security_log(p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_security_log') then return null; end if;
  return jsonb_build_object(
    'audit', coalesce((select jsonb_agg(x) from (select a.at, a.action, a.target, a.target_id, a.details, a.ip,
        (select p.name from public.person(a.actor) p) as actor_name from public.audit_log a order by a.at desc limit least(p_limit, 300)) x), '[]'),
    'events', coalesce((select jsonb_agg(x) from (select e.at, e.kind, e.details, e.ip,
        case when e.user_id is null then 'visitante' else (select p.name from public.person(e.user_id) p) end as user_name,
        (select u.email from auth.users u where u.id = e.user_id) as user_email
        from public.security_events e order by e.at desc limit least(p_limit, 300)) x), '[]'),
    'events_24h', (select count(*) from public.security_events where at > now() - interval '24 hours'));
end $$;

-- ---------- Gatilhos de auditoria (ações administrativas e mudanças sensíveis) ----------
create or replace function public.audit_workers()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if tg_op = 'DELETE' then
    if v_uid is distinct from old.user_id then
      perform public.log_audit('profissional_excluido', 'workers', old.id::text, jsonb_build_object('nome', old.full_name));
    end if;
    return old;
  end if;
  if new.status is distinct from old.status or new.featured is distinct from old.featured
     or new.vip_until is distinct from old.vip_until or new.rejection_reason is distinct from old.rejection_reason then
    if v_uid is null or public.is_admin() then
      perform public.log_audit('profissional_alterado', 'workers', new.id::text, jsonb_build_object('nome', new.full_name,
        'status', jsonb_build_array(old.status, new.status), 'destaque', jsonb_build_array(old.featured, new.featured),
        'vip_ate', jsonb_build_array(old.vip_until, new.vip_until)));
    end if;
  end if;
  return new;
end $$;
drop trigger if exists audit_workers_trg on public.workers;
create trigger audit_workers_trg after update or delete on public.workers
  for each row execute function public.audit_workers();

-- Tentativa de se dar aprovação/destaque/VIP pelo navegador: o guard desfaz e aqui registramos
create or replace function public.detect_worker_tamper()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() and tg_op = 'UPDATE' then
    -- compara o que a pessoa ENVIOU (antes do guard) com o que existia
    if new.featured is distinct from old.featured or new.vip_until is distinct from old.vip_until
       or new.user_id is distinct from old.user_id or new.approved_at is distinct from old.approved_at
       or (new.status is distinct from old.status and new.status = 'approved') then
      perform public.log_security('tentativa_alterar_campos_protegidos', jsonb_build_object('tabela', 'workers', 'id', old.id,
        'tentou', jsonb_build_object('status', new.status, 'featured', new.featured, 'vip_until', new.vip_until)));
    end if;
  elsif auth.uid() is not null and not public.is_admin() and tg_op = 'INSERT' then
    if new.status = 'approved' or new.featured or new.vip_until is not null then
      perform public.log_security('tentativa_alterar_campos_protegidos', jsonb_build_object('tabela', 'workers', 'insert', true));
    end if;
  end if;
  return new;
end $$;
-- roda ANTES do workers_guard (ordem alfabética dos gatilhos: "a_..." < "workers_guard_trg")
drop trigger if exists a_detect_worker_tamper_trg on public.workers;
create trigger a_detect_worker_tamper_trg before insert or update on public.workers
  for each row execute function public.detect_worker_tamper();

create or replace function public.audit_generic()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_row jsonb := to_jsonb(coalesce(new, old)); v_id text;
begin
  v_id := coalesce(v_row ->> 'id', v_row ->> 'code', v_row ->> 'user_id');
  -- conteúdo de usuário: só registra quando quem apaga NÃO é o autor (moderação)
  if tg_table_name in ('posts', 'post_comments', 'reviews') then
    if tg_op <> 'DELETE' or auth.uid() is not distinct from (v_row ->> 'author_id')::uuid then return null; end if;
    perform public.log_audit('conteudo_apagado_moderacao', tg_table_name, v_id,
      jsonb_build_object('autor', v_row ->> 'author_id', 'texto', left(coalesce(v_row ->> 'body', v_row ->> 'comment'), 300)));
    return null;
  end if;
  if tg_table_name in ('reports', 'content_reports') and tg_op = 'UPDATE' then
    if (to_jsonb(new) ->> 'status') is not distinct from (to_jsonb(old) ->> 'status') then return null; end if;
    perform public.log_audit('denuncia_' || (to_jsonb(new) ->> 'status'), tg_table_name, v_id, null);
    return null;
  end if;
  perform public.log_audit(lower(tg_op) || '_' || tg_table_name, tg_table_name, v_id,
    case when tg_op = 'UPDATE' then jsonb_build_object('antes', to_jsonb(old), 'depois', to_jsonb(new)) else v_row end);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['admins','banned_users','categories','professions','vip_plans','reports','content_reports','posts','post_comments','reviews'] loop
    execute format('drop trigger if exists audit_%1$s_trg on public.%1$I', t);
    if t in ('posts', 'post_comments', 'reviews') then
      execute format('create trigger audit_%1$s_trg after delete on public.%1$I for each row execute function public.audit_generic()', t);
    elsif t in ('reports', 'content_reports') then
      execute format('create trigger audit_%1$s_trg after update on public.%1$I for each row execute function public.audit_generic()', t);
    else
      execute format('create trigger audit_%1$s_trg after insert or update or delete on public.%1$I for each row execute function public.audit_generic()', t);
    end if;
  end loop;
end $$;

-- Pagamento VIP confirmado e aviso geral também entram na auditoria
create or replace function public.audit_vip_payments()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform public.log_audit('vip_pagamento_' || new.status, 'vip_payments', new.id::text,
      jsonb_build_object('plano', new.plan, 'valor', new.amount, 'mp', new.mp_payment_id, 'profissional', new.worker_id));
  end if;
  return null;
end $$;
drop trigger if exists audit_vip_payments_trg on public.vip_payments;
create trigger audit_vip_payments_trg after update on public.vip_payments
  for each row execute function public.audit_vip_payments();

-- ---------- Permissões ----------
alter table public.audit_log       enable row level security;
alter table public.security_events enable row level security;
revoke all on public.audit_log, public.security_events from public, anon, authenticated;
-- ninguém lê direto (só pela função admin_security_log); ninguém escreve/apaga pela API

revoke all on function public.request_ip(), public.log_audit(text, text, text, jsonb), public.log_security(text, jsonb),
  public.admin_guard(text), public.audit_workers(), public.detect_worker_tamper(), public.audit_generic(), public.audit_vip_payments()
  from public, anon, authenticated;
revoke all on function public.admin_security_status(), public.admin_require_mfa(), public.admin_touch(text), public.admin_security_log(int)
  from public, anon, authenticated;
grant execute on function public.admin_security_status(), public.admin_require_mfa(), public.admin_touch(text), public.admin_security_log(int)
  to authenticated;

-- =====================================================================
-- 15. BACKUPS: cópia diária de todos os dados em armazenamento privado
-- =====================================================================
-- Foto completa dos dados do app (sem senhas: o login fica no Supabase Auth). Só o servidor chama.
create or replace function public.backup_snapshot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb := jsonb_build_object('gerado_em', now(), 'versao', 1); t text; part jsonb;
begin
  foreach t in array array['categories','professions','admins','workers','worker_photos','reports','events','profiles','reviews','posts',
    'post_likes','post_comments','follows','conversations','messages','notifications','web_push_subscriptions','vip_plans','vip_payments',
    'terms_acceptance','banned_users','user_blocks','content_reports','audit_log','security_events',
    'referral_codes','referrals','referral_rewards'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into part;
    r := r || jsonb_build_object(t, part);
  end loop;
  -- contas (sem senha): e-mail e datas, para saber de quem é cada dado
  r := r || jsonb_build_object('users', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email, 'created_at', created_at)), '[]') from auth.users));
  return r;
end $$;

create or replace function public.admin_backup_check()
returns boolean language sql stable security definer set search_path = public as $$ select public.is_admin(); $$;

-- Bucket PRIVADO para os backups: só administradores baixam; só o servidor grava.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('backups', 'backups', false, 52428800, array['application/json','application/gzip'])
    on conflict (id) do update set public = false;
  end if;
end $$;
drop policy if exists "backups admin read" on storage.objects;
create policy "backups admin read" on storage.objects for select to authenticated
  using (bucket_id = 'backups' and public.is_admin());

revoke all on function public.backup_snapshot(), public.admin_backup_check() from public, anon, authenticated;
grant execute on function public.admin_backup_check() to authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.backup_snapshot() to service_role';
  end if;
end $$;

-- Estorno / contestação de um VIP já pago: tira os dias de VIP de volta (só o servidor chama)
create or replace function public.vip_mark_refunded(p_ref uuid, p_mp_payment_id text, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v record;
begin
  select * into v from public.vip_payments where id = p_ref for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if v.status = 'pending' then
    update public.vip_payments set status = 'failed' where id = p_ref;
    return jsonb_build_object('ok', true, 'pending_failed', true);
  end if;
  if v.status <> 'paid' or v.mp_payment_id is distinct from p_mp_payment_id then return jsonb_build_object('ok', false); end if;
  update public.vip_payments set status = 'failed' where id = p_ref;
  if v.worker_id is not null then
    update public.workers set vip_until = case when vip_until - make_interval(days => v.days) > now() then vip_until - make_interval(days => v.days) end
     where id = v.worker_id;
  end if;
  perform public.log_security('vip_estornado', jsonb_build_object('pagamento', p_ref, 'mp', p_mp_payment_id, 'situacao', p_status));
  return jsonb_build_object('ok', true, 'revoked', true);
end $$;
revoke all on function public.vip_mark_refunded(uuid, text, text) from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.vip_mark_refunded(uuid, text, text) to service_role';
  end if;
end $$;

-- =====================================================================
-- 16. 2 ETAPAS DO ADMIN PELO WHATSAPP
--   O servidor (função adm-whatsapp) gera um código de 6 números e manda pela API oficial do
--   WhatsApp. O código fica guardado só como hash, vale 5 minutos e aceita 5 tentativas.
--   Acertando, a sessão de login atual vira "verificada" por 12 horas — conferido pelo
--   is_admin() no banco, nunca pelo navegador.
-- =====================================================================
alter table public.admins add column if not exists whatsapp text;
alter table public.admins add column if not exists mfa_method text not null default 'totp';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'admins_mfa_method_chk') then
    alter table public.admins add constraint admins_mfa_method_chk check (mfa_method in ('totp', 'whatsapp'));
  end if;
end $$;

create table if not exists public.admin_wa_codes (
  user_id    uuid primary key references auth.users on delete cascade,
  session_id text not null,
  phone      text not null,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   int not null default 0,
  sent_at    timestamptz not null default now(),
  hour_start timestamptz not null default now(),
  sends_hour int not null default 1
);
create table if not exists public.admin_wa_sessions (
  session_id  text primary key,
  user_id     uuid not null references auth.users on delete cascade,
  verified_at timestamptz not null default now(),
  expires_at  timestamptz not null
);
alter table public.admin_wa_codes enable row level security;
alter table public.admin_wa_sessions enable row level security;
revoke all on public.admin_wa_codes, public.admin_wa_sessions from public, anon, authenticated;

create or replace function public.wa_code_hash(p_user uuid, p_session text, p_code text)
returns text language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(p_user::text || ':' || p_session || ':' || p_code, 'UTF8')), 'hex');
$$;
revoke all on function public.wa_code_hash(uuid, text, text) from public, anon, authenticated;

create or replace function public.wa_mask(p_phone text)
returns text language sql immutable set search_path = public as $$
  select case when p_phone is null then null else '+' || left(p_phone, 2) || ' (' || substr(p_phone, 3, 2) || ') •••••-' || right(p_phone, 4) end;
$$;
revoke all on function public.wa_mask(text) from public, anon, authenticated;

-- A sessão de login atual já passou pelo WhatsApp?
create or replace function public.wa_session_ok(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_wa_sessions s
                  where s.session_id = auth.jwt() ->> 'session_id' and s.user_id = p_user and s.expires_at > now());
$$;
revoke all on function public.wa_session_ok(uuid) from public, anon, authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a
                 where a.user_id = auth.uid()
                   and (not a.mfa_required
                        or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
                        or public.wa_session_ok(a.user_id)));
$$;

create or replace function public.admin_security_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when a.user_id is null then null else jsonb_build_object(
    'mfa_required', a.mfa_required,
    'method', a.mfa_method,
    'whatsapp', public.wa_mask(a.whatsapp),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'ok', public.is_admin()) end
  from (select 1) x left join public.admins a on a.user_id = auth.uid();
$$;

-- Só o servidor chama: gera o código e devolve para ele mandar no WhatsApp.
-- p_phone preenchido = cadastrar/trocar o número (exige já estar verificado se as 2 etapas estiverem ligadas).
create or replace function public.wa_otp_issue(p_user uuid, p_session text, p_aal text, p_phone text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record; c record; v_phone text; v_code text; v_verified boolean;
begin
  select * into a from public.admins where user_id = p_user;
  if not found then
    insert into public.security_events (user_id, kind, details) values (p_user, 'acesso_admin_negado', jsonb_build_object('funcao', 'codigo_whatsapp'));
    return jsonb_build_object('error', 'Acesso negado.');
  end if;
  if coalesce(p_session, '') = '' then return jsonb_build_object('error', 'Sessão inválida. Entre de novo.'); end if;
  v_verified := not a.mfa_required or p_aal = 'aal2'
    or exists (select 1 from public.admin_wa_sessions s where s.session_id = p_session and s.user_id = p_user and s.expires_at > now());
  if p_phone is not null then
    if a.mfa_required and not v_verified then
      return jsonb_build_object('error', 'Para trocar o número, entre primeiro com o código atual.');
    end if;
    v_phone := regexp_replace(p_phone, '\D', '', 'g');
    if length(v_phone) in (10, 11) then v_phone := '55' || v_phone; end if;
    if v_phone !~ '^55[1-9][0-9]9?[0-9]{8}$' then
      return jsonb_build_object('error', 'Número inválido. Use DDD + número, ex.: (92) 99123-4567.');
    end if;
  else
    v_phone := a.whatsapp;
    if v_phone is null then return jsonb_build_object('error', 'Nenhum WhatsApp cadastrado para as 2 etapas.'); end if;
  end if;
  select * into c from public.admin_wa_codes where user_id = p_user for update;
  if found then
    if c.sent_at > now() - interval '60 seconds' then
      return jsonb_build_object('error', 'Aguarde 1 minuto para pedir outro código.');
    end if;
    if c.hour_start > now() - interval '1 hour' and c.sends_hour >= 5 then
      insert into public.security_events (user_id, kind, details) values (p_user, 'codigos_whatsapp_demais', null);
      return jsonb_build_object('error', 'Muitos códigos pedidos. Tente de novo daqui a 1 hora.');
    end if;
  end if;
  v_code := lpad(((('x' || substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.admin_wa_codes (user_id, session_id, phone, code_hash, expires_at, attempts, sent_at, hour_start, sends_hour)
  values (p_user, p_session, v_phone, public.wa_code_hash(p_user, p_session, v_code), now() + interval '5 minutes', 0, now(), now(), 1)
  on conflict (user_id) do update set session_id = excluded.session_id, phone = excluded.phone, code_hash = excluded.code_hash,
    expires_at = excluded.expires_at, attempts = 0, sent_at = now(),
    hour_start = case when admin_wa_codes.hour_start > now() - interval '1 hour' then admin_wa_codes.hour_start else now() end,
    sends_hour = case when admin_wa_codes.hour_start > now() - interval '1 hour' then admin_wa_codes.sends_hour + 1 else 1 end;
  return jsonb_build_object('code', v_code, 'phone', v_phone, 'masked', public.wa_mask(v_phone));
end $$;
revoke all on function public.wa_otp_issue(uuid, text, text, text) from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.wa_otp_issue(uuid, text, text, text) to service_role';
    execute 'grant select, delete on public.admin_wa_codes to service_role';
  end if;
end $$;

-- O admin digita o código recebido no WhatsApp. Não usa "raise" para não desfazer a contagem de tentativas.
create or replace function public.admin_wa_verify(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c record; v_sess text := auth.jwt() ->> 'session_id'; v_new boolean;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    perform public.log_security('acesso_admin_negado', jsonb_build_object('funcao', 'admin_wa_verify'));
    return jsonb_build_object('ok', false, 'msg', 'Acesso negado.');
  end if;
  select * into c from public.admin_wa_codes where user_id = auth.uid() for update;
  if not found or c.session_id is distinct from v_sess or c.expires_at < now() then
    return jsonb_build_object('ok', false, 'msg', 'Código vencido. Peça um novo.');
  end if;
  if c.code_hash <> public.wa_code_hash(auth.uid(), v_sess, regexp_replace(coalesce(p_code, ''), '\D', '', 'g')) then
    if c.attempts + 1 >= 5 then
      delete from public.admin_wa_codes where user_id = auth.uid();
      perform public.log_security('codigo_whatsapp_errado', jsonb_build_object('tentativas', 5));
      return jsonb_build_object('ok', false, 'msg', 'Código errado 5 vezes. Peça um novo código.');
    end if;
    update public.admin_wa_codes set attempts = attempts + 1 where user_id = auth.uid();
    return jsonb_build_object('ok', false, 'msg', 'Código errado. Confira a mensagem no WhatsApp.');
  end if;
  delete from public.admin_wa_codes where user_id = auth.uid();
  delete from public.admin_wa_sessions where expires_at < now();
  insert into public.admin_wa_sessions (session_id, user_id, expires_at) values (v_sess, auth.uid(), now() + interval '12 hours')
  on conflict (session_id) do update set verified_at = now(), expires_at = excluded.expires_at, user_id = excluded.user_id;
  select (whatsapp is distinct from c.phone or not mfa_required or mfa_method <> 'whatsapp') into v_new from public.admins where user_id = auth.uid();
  if v_new then
    update public.admins set whatsapp = c.phone, mfa_method = 'whatsapp', mfa_required = true where user_id = auth.uid();
    perform public.log_audit('admin_2etapas_whatsapp', 'admins', auth.uid()::text, jsonb_build_object('numero', public.wa_mask(c.phone)));
  end if;
  return jsonb_build_object('ok', true, 'enabled', v_new);
end $$;
revoke all on function public.admin_wa_verify(text) from public, anon;
grant execute on function public.admin_wa_verify(text) to authenticated;

-- Ligar pelo app autenticador passa a usar o método "totp"
create or replace function public.admin_require_mfa()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    perform public.log_security('acesso_admin_negado', jsonb_build_object('funcao', 'admin_require_mfa')); return;
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Confirme o código do app autenticador primeiro.' using errcode = 'P0001';
  end if;
  update public.admins set mfa_required = true, mfa_method = 'totp' where user_id = auth.uid();
  perform public.log_audit('admin_2etapas_ligada', 'admins', auth.uid()::text, null);
end $$;
grant execute on function public.admin_security_status(), public.admin_require_mfa() to authenticated;

-- =====================================================================
-- 17. 2 ETAPAS DO ADMIN POR E-MAIL (mesma regra dos códigos do WhatsApp)
--   O código vai para o e-mail da conta do admin (não dá para escolher outro endereço).
-- =====================================================================
alter table public.admin_wa_codes add column if not exists channel text not null default 'whatsapp';
alter table public.admins drop constraint if exists admins_mfa_method_chk;
alter table public.admins add constraint admins_mfa_method_chk check (mfa_method in ('totp', 'whatsapp', 'email'));

create or replace function public.email_mask(p_email text)
returns text language sql immutable set search_path = public as $$
  select case when p_email is null then null
    else left(split_part(p_email, '@', 1), 2) || '•••••@' || split_part(p_email, '@', 2) end;
$$;
revoke all on function public.email_mask(text) from public, anon, authenticated;

create or replace function public.admin_security_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when a.user_id is null then null else jsonb_build_object(
    'mfa_required', a.mfa_required,
    'method', a.mfa_method,
    'whatsapp', public.wa_mask(a.whatsapp),
    'email', public.email_mask((select u.email from auth.users u where u.id = a.user_id)),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'ok', public.is_admin()) end
  from (select 1) x left join public.admins a on a.user_id = auth.uid();
$$;

-- Só o servidor chama: gera o código e devolve para ele mandar por e-mail.
create or replace function public.email_otp_issue(p_user uuid, p_session text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c record; v_email text; v_code text;
begin
  if not exists (select 1 from public.admins where user_id = p_user) then
    insert into public.security_events (user_id, kind, details) values (p_user, 'acesso_admin_negado', jsonb_build_object('funcao', 'codigo_email'));
    return jsonb_build_object('error', 'Acesso negado.');
  end if;
  if coalesce(p_session, '') = '' then return jsonb_build_object('error', 'Sessão inválida. Entre de novo.'); end if;
  select email into v_email from auth.users where id = p_user;
  if v_email is null then return jsonb_build_object('error', 'Conta sem e-mail.'); end if;
  select * into c from public.admin_wa_codes where user_id = p_user for update;
  if found then
    if c.sent_at > now() - interval '60 seconds' then
      return jsonb_build_object('error', 'Aguarde 1 minuto para pedir outro código.');
    end if;
    if c.hour_start > now() - interval '1 hour' and c.sends_hour >= 5 then
      insert into public.security_events (user_id, kind, details) values (p_user, 'codigos_demais', jsonb_build_object('canal', 'email'));
      return jsonb_build_object('error', 'Muitos códigos pedidos. Tente de novo daqui a 1 hora.');
    end if;
  end if;
  v_code := lpad(((('x' || substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.admin_wa_codes (user_id, session_id, phone, channel, code_hash, expires_at, attempts, sent_at, hour_start, sends_hour)
  values (p_user, p_session, v_email, 'email', public.wa_code_hash(p_user, p_session, v_code), now() + interval '10 minutes', 0, now(), now(), 1)
  on conflict (user_id) do update set session_id = excluded.session_id, phone = excluded.phone, channel = 'email', code_hash = excluded.code_hash,
    expires_at = excluded.expires_at, attempts = 0, sent_at = now(),
    hour_start = case when admin_wa_codes.hour_start > now() - interval '1 hour' then admin_wa_codes.hour_start else now() end,
    sends_hour = case when admin_wa_codes.hour_start > now() - interval '1 hour' then admin_wa_codes.sends_hour + 1 else 1 end;
  return jsonb_build_object('code', v_code, 'email', v_email, 'masked', public.email_mask(v_email));
end $$;
revoke all on function public.email_otp_issue(uuid, text) from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.email_otp_issue(uuid, text) to service_role';
  end if;
end $$;

-- O WhatsApp passa a gravar o canal também
create or replace function public.wa_otp_issue(p_user uuid, p_session text, p_aal text, p_phone text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record; c record; v_phone text; v_code text; v_verified boolean;
begin
  select * into a from public.admins where user_id = p_user;
  if not found then
    insert into public.security_events (user_id, kind, details) values (p_user, 'acesso_admin_negado', jsonb_build_object('funcao', 'codigo_whatsapp'));
    return jsonb_build_object('error', 'Acesso negado.');
  end if;
  if coalesce(p_session, '') = '' then return jsonb_build_object('error', 'Sessão inválida. Entre de novo.'); end if;
  v_verified := not a.mfa_required or p_aal = 'aal2'
    or exists (select 1 from public.admin_wa_sessions s where s.session_id = p_session and s.user_id = p_user and s.expires_at > now());
  if p_phone is not null then
    if a.mfa_required and not v_verified then
      return jsonb_build_object('error', 'Para trocar o número, entre primeiro com o código atual.');
    end if;
    v_phone := regexp_replace(p_phone, '\D', '', 'g');
    if length(v_phone) in (10, 11) then v_phone := '55' || v_phone; end if;
    if v_phone !~ '^55[1-9][0-9]9?[0-9]{8}$' then
      return jsonb_build_object('error', 'Número inválido. Use DDD + número, ex.: (92) 99123-4567.');
    end if;
  else
    v_phone := a.whatsapp;
    if v_phone is null then return jsonb_build_object('error', 'Nenhum WhatsApp cadastrado para as 2 etapas.'); end if;
  end if;
  select * into c from public.admin_wa_codes where user_id = p_user for update;
  if found then
    if c.sent_at > now() - interval '60 seconds' then
      return jsonb_build_object('error', 'Aguarde 1 minuto para pedir outro código.');
    end if;
    if c.hour_start > now() - interval '1 hour' and c.sends_hour >= 5 then
      insert into public.security_events (user_id, kind, details) values (p_user, 'codigos_whatsapp_demais', null);
      return jsonb_build_object('error', 'Muitos códigos pedidos. Tente de novo daqui a 1 hora.');
    end if;
  end if;
  v_code := lpad(((('x' || substr(md5(gen_random_uuid()::text || clock_timestamp()::text), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.admin_wa_codes (user_id, session_id, phone, channel, code_hash, expires_at, attempts, sent_at, hour_start, sends_hour)
  values (p_user, p_session, v_phone, 'whatsapp', public.wa_code_hash(p_user, p_session, v_code), now() + interval '5 minutes', 0, now(), now(), 1)
  on conflict (user_id) do update set session_id = excluded.session_id, phone = excluded.phone, channel = 'whatsapp', code_hash = excluded.code_hash,
    expires_at = excluded.expires_at, attempts = 0, sent_at = now(),
    hour_start = case when admin_wa_codes.hour_start > now() - interval '1 hour' then admin_wa_codes.hour_start else now() end,
    sends_hour = case when admin_wa_codes.hour_start > now() - interval '1 hour' then admin_wa_codes.sends_hour + 1 else 1 end;
  return jsonb_build_object('code', v_code, 'phone', v_phone, 'masked', public.wa_mask(v_phone));
end $$;

-- Conferência do código (WhatsApp ou e-mail). Não usa "raise" para não desfazer a contagem de tentativas.
create or replace function public.admin_wa_verify(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c record; v_sess text := auth.jwt() ->> 'session_id'; v_new boolean;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then
    perform public.log_security('acesso_admin_negado', jsonb_build_object('funcao', 'admin_wa_verify'));
    return jsonb_build_object('ok', false, 'msg', 'Acesso negado.');
  end if;
  select * into c from public.admin_wa_codes where user_id = auth.uid() for update;
  if not found or c.session_id is distinct from v_sess or c.expires_at < now() then
    return jsonb_build_object('ok', false, 'msg', 'Código vencido. Peça um novo.');
  end if;
  if c.code_hash <> public.wa_code_hash(auth.uid(), v_sess, regexp_replace(coalesce(p_code, ''), '\D', '', 'g')) then
    if c.attempts + 1 >= 5 then
      delete from public.admin_wa_codes where user_id = auth.uid();
      perform public.log_security('codigo_2etapas_errado', jsonb_build_object('tentativas', 5, 'canal', c.channel));
      return jsonb_build_object('ok', false, 'msg', 'Código errado 5 vezes. Peça um novo código.');
    end if;
    update public.admin_wa_codes set attempts = attempts + 1 where user_id = auth.uid();
    return jsonb_build_object('ok', false, 'msg', case when c.channel = 'email' then 'Código errado. Confira o e-mail mais recente.' else 'Código errado. Confira a mensagem no WhatsApp.' end);
  end if;
  delete from public.admin_wa_codes where user_id = auth.uid();
  delete from public.admin_wa_sessions where expires_at < now();
  insert into public.admin_wa_sessions (session_id, user_id, expires_at) values (v_sess, auth.uid(), now() + interval '12 hours')
  on conflict (session_id) do update set verified_at = now(), expires_at = excluded.expires_at, user_id = excluded.user_id;
  select (not mfa_required or mfa_method <> c.channel or (c.channel = 'whatsapp' and whatsapp is distinct from c.phone))
    into v_new from public.admins where user_id = auth.uid();
  if v_new then
    update public.admins set mfa_method = c.channel, mfa_required = true,
      whatsapp = case when c.channel = 'whatsapp' then c.phone else whatsapp end
     where user_id = auth.uid();
    perform public.log_audit('admin_2etapas_' || c.channel, 'admins', auth.uid()::text,
      jsonb_build_object('destino', case when c.channel = 'email' then public.email_mask(c.phone) else public.wa_mask(c.phone) end));
  end if;
  return jsonb_build_object('ok', true, 'enabled', v_new);
end $$;

-- =====================================================================
-- 18. INDICAÇÕES: link próprio de cada usuário; a cada 5 indicados que viram
--     profissional APROVADO, quem indicou ganha 7 dias de VIP (máx. 4 semanas a cada 30 dias).
-- =====================================================================
create table if not exists public.referral_codes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z2-9]{7}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.referrals (
  referred_id  uuid primary key references auth.users(id) on delete cascade,
  referrer_id  uuid not null references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  qualified_at timestamptz,
  check (referred_id <> referrer_id)
);
create index if not exists referrals_referrer_idx on public.referrals (referrer_id, qualified_at);
create table if not exists public.referral_rewards (
  id          bigint generated always as identity primary key,
  referrer_id uuid not null references auth.users(id) on delete cascade,
  days        int not null default 7 check (days between 1 and 31),
  granted_at  timestamptz not null default now(),
  applied_at  timestamptz,
  worker_id   uuid references public.workers(id) on delete set null
);
create index if not exists referral_rewards_ref_idx on public.referral_rewards (referrer_id, granted_at desc);
alter table public.referral_codes   enable row level security;
alter table public.referrals        enable row level security;
alter table public.referral_rewards enable row level security;
revoke all on public.referral_codes, public.referrals, public.referral_rewards from public, anon, authenticated;

-- Código do usuário logado (cria na primeira vez)
create or replace function public.my_referral_code()
returns text language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_code text; v_abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if v_uid is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  select code into v_code from public.referral_codes where user_id = v_uid;
  if v_code is not null then return v_code; end if;
  loop
    v_code := '';
    for i in 1..7 loop v_code := v_code || substr(v_abc, 1 + floor(random() * length(v_abc))::int, 1); end loop;
    begin
      insert into public.referral_codes (user_id, code) values (v_uid, v_code);
      return v_code;
    exception when unique_violation then
      select code into v_code from public.referral_codes where user_id = v_uid;
      if v_code is not null then return v_code; end if;
    end;
  end loop;
end $$;

-- Quem acabou de criar a conta pelo link registra quem indicou (só 1 vez, só conta nova)
create or replace function public.claim_referral(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_ref uuid; v_created timestamptz;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'msg', 'sem login'); end if;
  if exists (select 1 from public.referrals where referred_id = v_uid) then return jsonb_build_object('ok', false, 'msg', 'já indicado'); end if;
  select user_id into v_ref from public.referral_codes where code = upper(trim(coalesce(p_code, '')));
  if v_ref is null then return jsonb_build_object('ok', false, 'msg', 'código inválido'); end if;
  if v_ref = v_uid then return jsonb_build_object('ok', false, 'msg', 'próprio código'); end if;
  select created_at into v_created from auth.users where id = v_uid;
  if v_created < now() - interval '3 days' then return jsonb_build_object('ok', false, 'msg', 'conta antiga'); end if;
  if exists (select 1 from public.workers where user_id = v_uid and approved_at is not null) then
    return jsonb_build_object('ok', false, 'msg', 'já é profissional');
  end if;
  if public.is_banned(v_ref) then return jsonb_build_object('ok', false, 'msg', 'código inválido'); end if;
  insert into public.referrals (referred_id, referrer_id) values (v_uid, v_ref) on conflict do nothing;
  perform public.notify(v_ref, 'referral', 'Alguém entrou pelo seu convite!',
    'Quando essa pessoa cadastrar o serviço e for aprovada, conta para o seu VIP grátis.', '#/indicar');
  return jsonb_build_object('ok', true);
end $$;

-- Aplica os prêmios ainda não usados no perfil aprovado do usuário (se tiver)
create or replace function public.referral_apply_pending(p_user uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_worker uuid; v_days int;
begin
  select id into v_worker from public.workers where user_id = p_user and status = 'approved';
  if v_worker is null then return 0; end if;
  select coalesce(sum(days), 0) into v_days from public.referral_rewards where referrer_id = p_user and applied_at is null;
  if v_days = 0 then return 0; end if;
  update public.referral_rewards set applied_at = now(), worker_id = v_worker where referrer_id = p_user and applied_at is null;
  update public.workers set vip_until = greatest(coalesce(vip_until, now()), now()) + make_interval(days => v_days) where id = v_worker;
  return v_days;
end $$;

-- Confere se o usuário fechou mais um grupo de 5 aprovados e dá a semana de VIP
create or replace function public.referral_check(p_user uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_q int; v_given int; v_month int; n int := 0; v_applied int;
begin
  select count(*) into v_q from public.referrals where referrer_id = p_user and qualified_at is not null;
  select count(*) into v_given from public.referral_rewards where referrer_id = p_user;
  select count(*) into v_month from public.referral_rewards where referrer_id = p_user and granted_at > now() - interval '30 days';
  while v_q >= (v_given + 1) * 5 and v_month < 4 loop
    insert into public.referral_rewards (referrer_id, days) values (p_user, 7);
    v_given := v_given + 1; v_month := v_month + 1; n := n + 1;
  end loop;
  if n > 0 then
    v_applied := public.referral_apply_pending(p_user);
    perform public.notify(p_user, 'referral',
      case when n = 1 then 'Você ganhou 1 semana de VIP!' else 'Você ganhou ' || n || ' semanas de VIP!' end,
      case when v_applied > 0 then 'Seus indicados foram aprovados. Seu perfil já está em destaque — obrigado por indicar!'
           else 'Seus indicados foram aprovados. Cadastre seu serviço: o VIP é ativado assim que seu perfil for aprovado.' end,
      '#/indicar');
  end if;
  return n;
end $$;

-- Quando um profissional é aprovado pela 1ª vez: conta para quem indicou e libera VIP guardado
create or replace function public.referral_on_approve()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ref uuid;
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    update public.referrals set qualified_at = now()
     where referred_id = new.user_id and qualified_at is null
     returning referrer_id into v_ref;
    if v_ref is not null then perform public.referral_check(v_ref); end if;
    perform public.referral_apply_pending(new.user_id);
  end if;
  return null;
end $$;
drop trigger if exists referral_on_approve_trg on public.workers;
create trigger referral_on_approve_trg after insert or update of status on public.workers
  for each row execute function public.referral_on_approve();

-- Rodada diária (prêmios que passaram do limite do mês saem quando o limite libera)
create or replace function public.referral_process_all()
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select distinct referrer_id from public.referrals where qualified_at is not null loop
    n := n + public.referral_check(r.referrer_id);
  end loop;
  return n;
end $$;

-- Painel "Indique e ganhe" do usuário logado
create or replace function public.my_referrals()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_q int; v_given int;
begin
  if v_uid is null then raise exception 'Entre na sua conta.' using errcode = '42501'; end if;
  select count(*) into v_q from public.referrals where referrer_id = v_uid and qualified_at is not null;
  select count(*) into v_given from public.referral_rewards where referrer_id = v_uid;
  return jsonb_build_object(
    'code', public.my_referral_code(),
    'invited', (select count(*) from public.referrals where referrer_id = v_uid),
    'qualified', v_q,
    'progress', greatest(v_q - v_given * 5, 0),
    'weeks', v_given,
    'pending_days', (select coalesce(sum(days), 0) from public.referral_rewards where referrer_id = v_uid and applied_at is null),
    'month_weeks', (select count(*) from public.referral_rewards where referrer_id = v_uid and granted_at > now() - interval '30 days'),
    'people', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select split_part(coalesce(w.full_name, pr.display_name, 'Convidado'), ' ', 1) as name, r.created_at,
               case when r.qualified_at is not null then 'ok' when w.status = 'pending' then 'analise'
                    when w.status = 'rejected' then 'recusado' else 'sem_cadastro' end as status
        from public.referrals r
        left join public.workers w on w.user_id = r.referred_id
        left join public.profiles pr on pr.user_id = r.referred_id
        where r.referrer_id = v_uid order by r.created_at desc limit 100) x), '[]'::jsonb));
end $$;

revoke all on function public.my_referral_code(), public.claim_referral(text), public.referral_apply_pending(uuid),
  public.referral_check(uuid), public.referral_on_approve(), public.referral_process_all(), public.my_referrals()
  from public, anon, authenticated;
grant execute on function public.claim_referral(text), public.my_referrals() to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('indicacoes-diario', '20 6 * * *', 'select public.referral_process_all()');
  end if;
end $$;

-- =====================================================================
-- 19) DESEMPENHO: regras de acesso mais rápidas e índices nas chaves
--     (idempotente: pode reaplicar sem problema)
-- =====================================================================
-- 19.1 auth.uid()/auth.role()/auth.jwt() dentro de (select ...) é avaliado 1 vez por consulta, não 1 vez por linha.
do $$
declare p record; q text; w text; stmt text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and (coalesce(qual,'') ~ 'auth\.(uid|role|jwt)\(\)' or coalesce(with_check,'') ~ 'auth\.(uid|role|jwt)\(\)')
  loop
    q := p.qual; w := p.with_check;
    if q is not null then
      q := regexp_replace(regexp_replace(q, '\(\s*select\s+auth\.(uid|role|jwt)\(\)\s*(as\s+\w+\s*)?\)', 'auth.\1()', 'gi'),
                          'auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'g');
    end if;
    if w is not null then
      w := regexp_replace(regexp_replace(w, '\(\s*select\s+auth\.(uid|role|jwt)\(\)\s*(as\s+\w+\s*)?\)', 'auth.\1()', 'gi'),
                          'auth\.(uid|role|jwt)\(\)', '(select auth.\1())', 'g');
    end if;
    stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
         || case when q is not null then format(' using (%s)', q) else '' end
         || case when w is not null then format(' with check (%s)', w) else '' end;
    execute stmt;
  end loop;
end $$;

-- 19.2 índices nas chaves estrangeiras que ainda não tinham
create index if not exists admin_wa_sessions_user_idx    on public.admin_wa_sessions (user_id);
create index if not exists content_reports_reporter_idx  on public.content_reports (reporter_id);
create index if not exists content_reports_target_idx    on public.content_reports (target_user_id);
create index if not exists messages_sender_idx           on public.messages (sender_id);
create index if not exists post_comments_author_idx      on public.post_comments (author_id);
create index if not exists post_likes_user_idx           on public.post_likes (user_id);
create index if not exists posts_author_idx              on public.posts (author_id);
create index if not exists referral_rewards_worker_idx   on public.referral_rewards (worker_id);
create index if not exists reports_worker_idx            on public.reports (worker_id);
create index if not exists reviews_author_idx            on public.reviews (author_id);
create index if not exists vip_payments_plan_idx         on public.vip_payments (plan);
create index if not exists vip_payments_worker_idx       on public.vip_payments (worker_id);
create index if not exists workers_profession_idx        on public.workers (profession_id);

-- =====================================================================
-- 20) INTERAÇÃO: pedidos, status de 24 h, mural da comunidade e conquistas
--     (idempotente: pode reaplicar sem problema)
-- =====================================================================

-- ---------- 20.1 Tabelas ----------
create table if not exists public.requests (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  community   text not null check (community = any(public.community_list())),
  title       text not null check (char_length(trim(title)) between 5 and 80),
  body        text check (char_length(body) <= 500),
  status      text not null default 'open' check (status in ('open','closed')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '15 days'
);
create index if not exists requests_created_idx  on public.requests (created_at desc);
create index if not exists requests_author_idx   on public.requests (author_id);
create index if not exists requests_category_idx on public.requests (category_id);

create table if not exists public.request_replies (
  id         uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  worker_id  uuid not null references public.workers(id) on delete cascade,
  author_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body       text not null check (char_length(trim(body)) between 3 and 300),
  created_at timestamptz not null default now(),
  unique (request_id, worker_id)
);
create index if not exists request_replies_worker_idx on public.request_replies (worker_id);
create index if not exists request_replies_author_idx on public.request_replies (author_id);

create table if not exists public.statuses (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  author_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body       text not null default '' check (char_length(body) <= 140),
  photo      text check (char_length(photo) <= 300),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  check (char_length(trim(body)) > 0 or photo is not null)
);
create index if not exists statuses_worker_idx  on public.statuses (worker_id, created_at desc);
create index if not exists statuses_expires_idx on public.statuses (expires_at);
create index if not exists statuses_author_idx  on public.statuses (author_id);

create table if not exists public.mural_posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('aviso','vaga','venda','doacao','evento')),
  community  text not null check (community = any(public.community_list())),
  body       text not null check (char_length(trim(body)) between 5 and 600),
  photo      text check (char_length(photo) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists mural_posts_created_idx on public.mural_posts (created_at desc);
create index if not exists mural_posts_author_idx  on public.mural_posts (author_id);

create table if not exists public.mural_likes (
  post_id    uuid not null references public.mural_posts(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists mural_likes_user_idx on public.mural_likes (user_id);

create table if not exists public.mural_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.mural_posts(id) on delete cascade,
  author_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body       text not null check (char_length(trim(body)) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists mural_comments_post_idx   on public.mural_comments (post_id, created_at);
create index if not exists mural_comments_author_idx on public.mural_comments (author_id);

-- ---------- 20.2 Regras (gatilhos) ----------
create or replace function public.requests_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  new.title := trim(new.title); new.body := nullif(trim(coalesce(new.body, '')), '');
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid; new.created_at := now(); new.status := 'open'; new.expires_at := now() + interval '15 days';
    if not public.has_name(v_uid) then raise exception 'Informe seu nome antes de pedir.' using errcode = 'P0001'; end if;
    perform public.assert_can_interact(v_uid);
    if (select count(*) from public.requests where author_id = v_uid and created_at > now() - interval '1 day') >= 3 then
      raise exception 'Limite de 3 pedidos por dia.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists requests_guard_trg on public.requests;
create trigger requests_guard_trg before insert on public.requests for each row execute function public.requests_guard();

-- avisa os profissionais da categoria que atendem aquela comunidade
create or replace function public.requests_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare w record;
begin
  if new.category_id is null then return null; end if;
  for w in select user_id from public.workers
            where status = 'approved' and category_id = new.category_id and user_id <> new.author_id
              and (community = new.community or new.community = any(serves_communities))
              and not public.blocked_between(user_id, new.author_id)
            limit 200 loop
    perform public.notify(w.user_id, 'request', 'Novo pedido: ' || new.title, 'Alguém em ' || new.community || ' precisa de um profissional como você. Responda!', '#/pedidos');
  end loop;
  return null;
end $$;
drop trigger if exists requests_notify_trg on public.requests;
create trigger requests_notify_trg after insert on public.requests for each row execute function public.requests_notify();

create or replace function public.request_replies_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); r record;
begin
  new.body := trim(new.body);
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid; new.created_at := now();
    if not (public.owns_worker(new.worker_id) and public.worker_is_public(new.worker_id)) then
      raise exception 'Só profissionais aprovados podem responder pedidos.' using errcode = 'P0001';
    end if;
    perform public.assert_can_interact(v_uid);
    select * into r from public.requests where id = new.request_id;
    if not found or r.status <> 'open' or r.expires_at < now() then
      raise exception 'Este pedido já foi encerrado.' using errcode = 'P0001';
    end if;
    if r.author_id = v_uid then raise exception 'Você não pode responder ao seu próprio pedido.' using errcode = 'P0001'; end if;
    if public.blocked_between(v_uid, r.author_id) then raise exception 'Não é possível responder a este pedido.' using errcode = 'P0001'; end if;
    if (select count(*) from public.request_replies where author_id = v_uid and created_at > now() - interval '1 day') >= 30 then
      raise exception 'Limite de respostas por dia atingido.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists request_replies_guard_trg on public.request_replies;
create trigger request_replies_guard_trg before insert on public.request_replies for each row execute function public.request_replies_guard();

create or replace function public.request_replies_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_name text;
begin
  select * into r from public.requests where id = new.request_id;
  select full_name into v_name from public.workers where id = new.worker_id;
  perform public.notify(r.author_id, 'request_reply', v_name || ' respondeu ao seu pedido', left(new.body, 120), '#/pedidos?meus=1');
  return null;
end $$;
drop trigger if exists request_replies_notify_trg on public.request_replies;
create trigger request_replies_notify_trg after insert on public.request_replies for each row execute function public.request_replies_notify();

create or replace function public.statuses_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  new.body := trim(coalesce(new.body, ''));
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid; new.created_at := now(); new.expires_at := now() + interval '24 hours';
    if not (public.owns_worker(new.worker_id) and public.worker_is_public(new.worker_id)) then
      raise exception 'Só profissionais aprovados podem postar status.' using errcode = 'P0001';
    end if;
    perform public.assert_can_interact(v_uid);
    if new.photo is not null and (new.photo not like v_uid::text || '/%') then
      raise exception 'Foto inválida.' using errcode = 'P0001';
    end if;
    if (select count(*) from public.statuses where worker_id = new.worker_id and created_at > now() - interval '1 day') >= 10 then
      raise exception 'Limite de 10 status por dia.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists statuses_guard_trg on public.statuses;
create trigger statuses_guard_trg before insert on public.statuses for each row execute function public.statuses_guard();

create or replace function public.mural_posts_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  new.body := trim(new.body);
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid; new.created_at := now();
    if not public.has_name(v_uid) then raise exception 'Informe seu nome antes de publicar.' using errcode = 'P0001'; end if;
    perform public.assert_can_interact(v_uid);
    if new.photo is not null and (new.photo not like v_uid::text || '/%') then
      raise exception 'Foto inválida.' using errcode = 'P0001';
    end if;
    if (select count(*) from public.mural_posts where author_id = v_uid and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Limite de 5 avisos por dia no mural.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists mural_posts_guard_trg on public.mural_posts;
create trigger mural_posts_guard_trg before insert on public.mural_posts for each row execute function public.mural_posts_guard();

create or replace function public.mural_comments_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_author uuid;
begin
  new.body := trim(new.body);
  if v_uid is not null and not public.is_admin() then
    new.author_id := v_uid; new.created_at := now();
    if not public.has_name(v_uid) then raise exception 'Informe seu nome antes de comentar.' using errcode = 'P0001'; end if;
    perform public.assert_can_interact(v_uid);
    select author_id into v_author from public.mural_posts where id = new.post_id;
    if v_author is null then raise exception 'Aviso não encontrado.' using errcode = 'P0001'; end if;
    if public.blocked_between(v_uid, v_author) then raise exception 'Não é possível comentar neste aviso.' using errcode = 'P0001'; end if;
    if (select count(*) from public.mural_comments where author_id = v_uid and created_at > now() - interval '1 minute') >= 10 then
      raise exception 'Muitos comentários seguidos. Espere um pouco.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists mural_comments_guard_trg on public.mural_comments;
create trigger mural_comments_guard_trg before insert on public.mural_comments for each row execute function public.mural_comments_guard();

create or replace function public.mural_comments_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_author uuid; v_name text;
begin
  select author_id into v_author from public.mural_posts where id = new.post_id;
  select name into v_name from public.person(new.author_id);
  perform public.notify(v_author, 'comment', v_name || ' comentou no seu aviso', left(new.body, 120), '#/mural');
  return null;
end $$;
drop trigger if exists mural_comments_notify_trg on public.mural_comments;
create trigger mural_comments_notify_trg after insert on public.mural_comments for each row execute function public.mural_comments_notify();

create or replace function public.mural_post_is_public(p_post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.mural_posts m where m.id = p_post
                  and not exists (select 1 from public.banned_users b where b.user_id = m.author_id)
                  and not public.blocked_between(auth.uid(), m.author_id));
$$;

-- ---------- 20.3 Views públicas ----------
create or replace view public.requests_public as
select r.id, r.title, r.body, r.community, r.status, r.created_at, r.expires_at,
       r.category_id, c.name as category_name, c.slug as category_slug, c.icon as category_icon,
       split_part(coalesce(aw.full_name, pr.display_name, 'Usuário'), ' ', 1) as author_name,
       (r.author_id = auth.uid()) as is_mine,
       (select count(*)::int from public.request_replies rr where rr.request_id = r.id) as replies_count,
       exists (select 1 from public.request_replies rr join public.workers w on w.id = rr.worker_id
                where rr.request_id = r.id and w.user_id = auth.uid()) as i_replied,
       exists (select 1 from public.workers w where w.user_id = auth.uid() and w.status = 'approved' and w.category_id = r.category_id
                 and (w.community = r.community or r.community = any(w.serves_communities))) as for_me
from public.requests r
left join public.categories c on c.id = r.category_id
left join public.workers aw on aw.user_id = r.author_id and aw.status = 'approved'
left join public.profiles pr on pr.user_id = r.author_id
where (r.author_id = auth.uid() or (r.status = 'open' and r.expires_at > now()))
  and not exists (select 1 from public.banned_users b where b.user_id = r.author_id)
  and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = r.author_id);

create or replace view public.request_replies_public as
select rr.id, rr.request_id, rr.body, rr.created_at, rr.worker_id,
       w.full_name as worker_name, w.photo_path as worker_photo, w.profession as worker_profession, w.whatsapp as worker_whatsapp,
       (rr.author_id = auth.uid()) as is_mine
from public.request_replies rr
join public.requests r on r.id = rr.request_id
join public.workers w on w.id = rr.worker_id and w.status = 'approved'
where (r.author_id = auth.uid() or rr.author_id = auth.uid() or public.is_admin())
  and not exists (select 1 from public.banned_users b where b.user_id = rr.author_id)
  and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = rr.author_id);

create or replace view public.statuses_public as
select s.id, s.worker_id, s.body, s.photo, s.created_at, s.expires_at,
       w.full_name as worker_name, w.photo_path as worker_photo, w.profession as worker_profession,
       (s.author_id = auth.uid()) as is_mine,
       exists (select 1 from public.follows f where f.worker_id = s.worker_id and f.follower_id = auth.uid()) as following
from public.statuses s
join public.workers w on w.id = s.worker_id and w.status = 'approved'
where s.expires_at > now()
  and not exists (select 1 from public.banned_users b where b.user_id = s.author_id)
  and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = s.author_id);

create or replace view public.mural_public as
select m.id, m.kind, m.community, m.body, m.photo, m.created_at,
       coalesce(aw.full_name, pr.display_name, 'Usuário') as author_name,
       aw.photo_path as author_photo, aw.id as author_worker_id,
       (m.author_id = auth.uid()) as is_mine,
       (select count(*)::int from public.mural_likes l where l.post_id = m.id) as likes_count,
       (select count(*)::int from public.mural_comments c where c.post_id = m.id) as comments_count,
       exists (select 1 from public.mural_likes l where l.post_id = m.id and l.user_id = auth.uid()) as liked_by_me
from public.mural_posts m
left join public.workers aw on aw.user_id = m.author_id and aw.status = 'approved'
left join public.profiles pr on pr.user_id = m.author_id
where m.created_at > now() - interval '60 days'
  and not exists (select 1 from public.banned_users b where b.user_id = m.author_id)
  and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = m.author_id);

create or replace view public.mural_comments_public as
select c.id, c.post_id, c.body, c.created_at,
       coalesce(aw.full_name, pr.display_name, 'Usuário') as author_name,
       aw.photo_path as author_photo, aw.id as author_worker_id,
       (c.author_id = auth.uid()) as is_mine,
       (c.author_id = auth.uid() or m.author_id = auth.uid() or public.is_admin()) as can_delete
from public.mural_comments c
join public.mural_posts m on m.id = c.post_id
left join public.workers aw on aw.user_id = c.author_id and aw.status = 'approved'
left join public.profiles pr on pr.user_id = c.author_id
where not exists (select 1 from public.banned_users b where b.user_id = c.author_id)
  and not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = c.author_id);

-- ---------- 20.4 Encerrar pedido ----------
create or replace function public.close_request(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.requests set status = 'closed' where id = p_id and (author_id = auth.uid() or public.is_admin());
$$;

-- ---------- 20.5 Conquistas e profissional da semana ----------
create or replace function public.worker_achievements(p_worker uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w record; v_gal int; v_rc int; v_ra numeric; v_posts int; v_fol int; v_rep int;
begin
  select * into w from public.workers where id = p_worker and status = 'approved';
  if not found then return null; end if;
  select count(*) into v_gal from public.worker_photos where worker_id = p_worker;
  select count(*), coalesce(avg(rating), 0) into v_rc, v_ra from public.reviews where worker_id = p_worker;
  select count(*) into v_posts from public.posts where worker_id = p_worker;
  select count(*) into v_fol from public.follows where worker_id = p_worker;
  select count(*) into v_rep from public.request_replies where worker_id = p_worker;
  return jsonb_build_object(
    'perfil_completo', (w.photo_path is not null and char_length(w.description) >= 40 and cardinality(w.services) >= 1 and v_gal >= 1),
    'galeria', v_gal >= 3,
    'primeira_avaliacao', v_rc >= 1,
    'bem_avaliado', (v_rc >= 3 and v_ra >= 4.5),
    'queridinho', v_rc >= 10,
    'ativo', v_posts >= 3,
    'seguido', v_fol >= 10,
    'prestativo', v_rep >= 3,
    'vip', coalesce(w.vip_until > now(), false));
end $$;

create or replace function public.worker_of_week()
returns setof public.workers_public language plpgsql stable security definer set search_path = public as $$
declare v_days int; v_id uuid;
begin
  foreach v_days in array array[7, 30, 90] loop
    select w.id into v_id
      from public.workers w
     where w.status = 'approved'
       and (select count(*) from public.reviews r where r.worker_id = w.id and r.rating >= 4 and r.created_at > now() - make_interval(days => v_days)) * 5
         + (select count(*) from public.posts p where p.worker_id = w.id and p.created_at > now() - make_interval(days => v_days)) * 2
         + (select count(*) from public.statuses s where s.worker_id = w.id and s.created_at > now() - make_interval(days => v_days))
         + (select count(*) from public.follows f where f.worker_id = w.id and f.created_at > now() - make_interval(days => v_days)) * 2
         + (select count(*) from public.request_replies q where q.worker_id = w.id and q.created_at > now() - make_interval(days => v_days)) * 3 > 0
     order by (select count(*) from public.reviews r where r.worker_id = w.id and r.rating >= 4 and r.created_at > now() - make_interval(days => v_days)) * 5
            + (select count(*) from public.posts p where p.worker_id = w.id and p.created_at > now() - make_interval(days => v_days)) * 2
            + (select count(*) from public.statuses s where s.worker_id = w.id and s.created_at > now() - make_interval(days => v_days))
            + (select count(*) from public.follows f where f.worker_id = w.id and f.created_at > now() - make_interval(days => v_days)) * 2
            + (select count(*) from public.request_replies q where q.worker_id = w.id and q.created_at > now() - make_interval(days => v_days)) * 3 desc,
              w.approved_at
     limit 1;
    if v_id is not null then
      return query select * from public.workers_public where id = v_id;
      return;
    end if;
  end loop;
end $$;

-- ---------- 20.6 Denúncia, bloqueio e moderação dos novos conteúdos ----------
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.content_reports'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%target_type%' loop
    execute format('alter table public.content_reports drop constraint %I', c);
  end loop;
  alter table public.content_reports add constraint content_reports_target_type_check
    check (target_type in ('post','comment','review','conversation','request','status','mural','mural_comment'));
end $$;

create or replace function public.content_author(p_type text, p_id uuid, out author uuid, out snap text)
language plpgsql stable security definer set search_path = public as $$
declare c record;
begin
  if p_type = 'post' then
    select author_id, left(body || coalesce(' [fotos: ' || array_to_string(photos, ', ') || ']', ''), 2000) into author, snap from public.posts where id = p_id;
  elsif p_type = 'comment' then
    select author_id, body into author, snap from public.post_comments where id = p_id;
  elsif p_type = 'review' then
    select author_id, rating || ' estrela(s): ' || coalesce(comment, '') into author, snap from public.reviews where id = p_id;
  elsif p_type = 'conversation' then
    select * into c from public.conversations where id = p_id;
    if found then
      author := case when c.client_id = auth.uid() then public.worker_owner(c.worker_id) else c.client_id end;
      select left(string_agg(to_char(m.created_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' — ' || m.body, E'\n' order by m.created_at), 2000)
        into snap from (select * from public.messages where conversation_id = p_id and sender_id = author order by created_at desc limit 15) m;
    end if;
  elsif p_type = 'worker' then
    select user_id, full_name into author, snap from public.workers where id = p_id;
  elsif p_type = 'request' then
    select author_id, left(title || coalesce(' — ' || body, ''), 2000) into author, snap from public.requests where id = p_id;
  elsif p_type = 'status' then
    select author_id, left(body || coalesce(' [foto: ' || photo || ']', ''), 2000) into author, snap from public.statuses where id = p_id;
  elsif p_type = 'mural' then
    select author_id, left(body || coalesce(' [foto: ' || photo || ']', ''), 2000) into author, snap from public.mural_posts where id = p_id;
  elsif p_type = 'mural_comment' then
    select author_id, body into author, snap from public.mural_comments where id = p_id;
  end if;
end $$;

create or replace function public.report_content(p_type text, p_id uuid, p_reason text, p_details text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_author uuid; v_snap text; a record;
begin
  if v_uid is null then raise exception 'Entre na sua conta para denunciar.' using errcode = '42501'; end if;
  if p_type not in ('post','comment','review','conversation','request','status','mural','mural_comment') then raise exception 'Tipo inválido.' using errcode = 'P0001'; end if;
  if p_type = 'conversation' and not public.is_participant(p_id) then raise exception 'Conversa não encontrada.' using errcode = '42501'; end if;
  select author, snap into v_author, v_snap from public.content_author(p_type, p_id);
  if v_author is null then raise exception 'Conteúdo não encontrado.' using errcode = 'P0001'; end if;
  if v_author = v_uid then raise exception 'Você não pode denunciar o seu próprio conteúdo.' using errcode = 'P0001'; end if;
  if (select count(*) from public.content_reports where reporter_id = v_uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Muitas denúncias hoje. Tente amanhã.' using errcode = 'P0001';
  end if;
  insert into public.content_reports (target_type, target_id, target_user_id, reporter_id, reason, details, snapshot)
  values (p_type, p_id, v_author, v_uid, p_reason, nullif(left(trim(p_details), 500), ''), v_snap);
  for a in select user_id from public.admins loop
    perform public.notify(a.user_id, 'report', 'Nova denúncia de conteúdo', 'Abra o painel para analisar.', '#/admin/denuncias');
  end loop;
end $$;

create or replace function public.block_author(p_type text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_author uuid;
begin
  if v_uid is null then raise exception 'Entre na sua conta para bloquear.' using errcode = '42501'; end if;
  if p_type not in ('post','comment','review','conversation','worker','request','status','mural','mural_comment') then raise exception 'Tipo inválido.' using errcode = 'P0001'; end if;
  if p_type = 'conversation' and not public.is_participant(p_id) then raise exception 'Conversa não encontrada.' using errcode = '42501'; end if;
  select author into v_author from public.content_author(p_type, p_id);
  if v_author is null then raise exception 'Pessoa não encontrada.' using errcode = 'P0001'; end if;
  if v_author = v_uid then raise exception 'Você não pode bloquear a si mesmo.' using errcode = 'P0001'; end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (v_uid, v_author) on conflict do nothing;
  delete from public.follows f using public.workers w
   where w.id = f.worker_id and ((f.follower_id = v_uid and w.user_id = v_author) or (f.follower_id = v_author and w.user_id = v_uid));
end $$;

-- ---------- 20.7 Acesso (RLS e permissões) ----------
alter table public.requests        enable row level security;
alter table public.request_replies enable row level security;
alter table public.statuses        enable row level security;
alter table public.mural_posts     enable row level security;
alter table public.mural_likes     enable row level security;
alter table public.mural_comments  enable row level security;

revoke all on public.requests, public.request_replies, public.statuses, public.mural_posts, public.mural_likes, public.mural_comments,
              public.requests_public, public.request_replies_public, public.statuses_public, public.mural_public, public.mural_comments_public
  from anon, authenticated;
grant select on public.requests_public, public.statuses_public, public.mural_public, public.mural_comments_public to anon, authenticated;
grant select on public.request_replies_public to authenticated;
grant select, insert, delete on public.requests, public.request_replies, public.statuses, public.mural_posts, public.mural_likes, public.mural_comments to authenticated;

drop policy if exists requests_select on public.requests;
drop policy if exists requests_insert on public.requests;
drop policy if exists requests_delete on public.requests;
create policy requests_select on public.requests for select to authenticated using (author_id = (select auth.uid()) or public.is_admin());
create policy requests_insert on public.requests for insert to authenticated with check (author_id = (select auth.uid()));
create policy requests_delete on public.requests for delete to authenticated using (author_id = (select auth.uid()) or public.is_admin());

drop policy if exists request_replies_select on public.request_replies;
drop policy if exists request_replies_insert on public.request_replies;
drop policy if exists request_replies_delete on public.request_replies;
create policy request_replies_select on public.request_replies for select to authenticated using (author_id = (select auth.uid()) or public.is_admin());
create policy request_replies_insert on public.request_replies for insert to authenticated with check (author_id = (select auth.uid()) and public.owns_worker(worker_id));
create policy request_replies_delete on public.request_replies for delete to authenticated using (author_id = (select auth.uid()) or public.is_admin());

drop policy if exists statuses_select on public.statuses;
drop policy if exists statuses_insert on public.statuses;
drop policy if exists statuses_delete on public.statuses;
create policy statuses_select on public.statuses for select to authenticated using (author_id = (select auth.uid()) or public.is_admin());
create policy statuses_insert on public.statuses for insert to authenticated with check (author_id = (select auth.uid()) and public.owns_worker(worker_id));
create policy statuses_delete on public.statuses for delete to authenticated using (author_id = (select auth.uid()) or public.is_admin());

drop policy if exists mural_posts_select on public.mural_posts;
drop policy if exists mural_posts_insert on public.mural_posts;
drop policy if exists mural_posts_delete on public.mural_posts;
create policy mural_posts_select on public.mural_posts for select to authenticated using (author_id = (select auth.uid()) or public.is_admin());
create policy mural_posts_insert on public.mural_posts for insert to authenticated with check (author_id = (select auth.uid()));
create policy mural_posts_delete on public.mural_posts for delete to authenticated using (author_id = (select auth.uid()) or public.is_admin());

drop policy if exists mural_likes_select on public.mural_likes;
drop policy if exists mural_likes_insert on public.mural_likes;
drop policy if exists mural_likes_delete on public.mural_likes;
create policy mural_likes_select on public.mural_likes for select to authenticated using (user_id = (select auth.uid()));
create policy mural_likes_insert on public.mural_likes for insert to authenticated with check (user_id = (select auth.uid()) and public.mural_post_is_public(post_id));
create policy mural_likes_delete on public.mural_likes for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists mural_comments_select on public.mural_comments;
drop policy if exists mural_comments_insert on public.mural_comments;
drop policy if exists mural_comments_delete on public.mural_comments;
create policy mural_comments_select on public.mural_comments for select to authenticated
  using (author_id = (select auth.uid()) or public.is_admin()
         or exists (select 1 from public.mural_posts m where m.id = post_id and m.author_id = (select auth.uid())));
create policy mural_comments_insert on public.mural_comments for insert to authenticated with check (author_id = (select auth.uid()) and public.mural_post_is_public(post_id));
create policy mural_comments_delete on public.mural_comments for delete to authenticated
  using (author_id = (select auth.uid()) or public.is_admin()
         or exists (select 1 from public.mural_posts m where m.id = post_id and m.author_id = (select auth.uid())));

revoke all on function public.requests_guard(), public.requests_notify(), public.request_replies_guard(), public.request_replies_notify(),
  public.statuses_guard(), public.mural_posts_guard(), public.mural_comments_guard(), public.mural_comments_notify(),
  public.mural_post_is_public(uuid), public.close_request(uuid), public.worker_achievements(uuid), public.worker_of_week()
  from public, anon, authenticated;
grant execute on function public.mural_post_is_public(uuid), public.close_request(uuid) to authenticated;
grant execute on function public.worker_achievements(uuid), public.worker_of_week() to anon, authenticated;

-- ---------- 20.8 Limpeza diária e backup ----------
create or replace function public.cleanup_interaction()
returns void language sql security definer set search_path = public as $$
  delete from public.statuses where expires_at < now() - interval '1 day';
  delete from public.requests where expires_at < now() - interval '30 days';
$$;
revoke all on function public.cleanup_interaction() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('limpeza-interacao', '40 6 * * *', 'select public.cleanup_interaction()');
  end if;
end $$;

create or replace function public.backup_snapshot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb := jsonb_build_object('gerado_em', now(), 'versao', 2); t text; part jsonb;
begin
  foreach t in array array['categories','professions','admins','workers','worker_photos','reports','events','profiles','reviews','posts',
    'post_likes','post_comments','follows','conversations','messages','notifications','web_push_subscriptions','vip_plans','vip_payments',
    'terms_acceptance','banned_users','user_blocks','content_reports','audit_log','security_events',
    'referral_codes','referrals','referral_rewards',
    'requests','request_replies','statuses','mural_posts','mural_likes','mural_comments',
    'polls','poll_options','poll_votes','spotlight','scheduled_broadcasts','suggestions','admin_news','news_optout'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into part;
    r := r || jsonb_build_object(t, part);
  end loop;
  r := r || jsonb_build_object('users', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email, 'created_at', created_at)), '[]') from auth.users));
  return r;
end $$;
revoke all on function public.backup_snapshot() from public, anon, authenticated;
do $$ begin
  if exists (select from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.backup_snapshot() to service_role';
  end if;
end $$;

-- =====================================================================
-- 21) ENQUETES: o administrador pergunta, a comunidade vota
-- =====================================================================
create table if not exists public.polls (
  id         uuid primary key default gen_random_uuid(),
  question   text not null check (char_length(trim(question)) between 5 and 140),
  community  text check (community is null or community = any(public.community_list())),   -- null = todas
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  closes_at  timestamptz,
  closed     boolean not null default false
);
create index if not exists polls_created_idx on public.polls (created_at desc);

create table if not exists public.poll_options (
  id       uuid primary key default gen_random_uuid(),
  poll_id  uuid not null references public.polls(id) on delete cascade,
  label    text not null check (char_length(trim(label)) between 1 and 60),
  position smallint not null default 0
);
create index if not exists poll_options_poll_idx on public.poll_options (poll_id, position);

create table if not exists public.poll_votes (
  poll_id    uuid not null references public.polls(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  option_id  uuid not null references public.poll_options(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
create index if not exists poll_votes_option_idx on public.poll_votes (option_id);

-- só o administrador mexe na pergunta; depois de criada, só dá para encerrar/reabrir e mudar o prazo
create or replace function public.polls_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.question := old.question; new.community := old.community; new.created_by := old.created_by; new.created_at := old.created_at;
  else
    new.question := trim(new.question); new.created_at := now(); new.created_by := coalesce(auth.uid(), new.created_by);
  end if;
  return new;
end $$;
drop trigger if exists polls_guard_trg on public.polls;
create trigger polls_guard_trg before insert or update on public.polls for each row execute function public.polls_guard();

-- voto: uma vez só, enquete aberta, opção da própria enquete
create or replace function public.poll_votes_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); p record;
begin
  if v_uid is not null then
    new.user_id := v_uid; new.created_at := now();
    if not public.has_name(v_uid) then raise exception 'Informe seu nome antes de votar.' using errcode = 'P0001'; end if;
    perform public.assert_can_interact(v_uid);
  end if;
  select * into p from public.polls where id = new.poll_id;
  if not found or p.closed or (p.closes_at is not null and p.closes_at <= now()) then
    raise exception 'Esta enquete já foi encerrada.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.poll_options o where o.id = new.option_id and o.poll_id = new.poll_id) then
    raise exception 'Opção inválida.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists poll_votes_guard_trg on public.poll_votes;
create trigger poll_votes_guard_trg before insert on public.poll_votes for each row execute function public.poll_votes_guard();

-- cria enquete + opções de uma vez (e, se quiser, avisa todo mundo)
create or replace function public.admin_create_poll(p_question text, p_options text[], p_community text default null, p_days int default null, p_notify boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_opts text[]; i int;
begin
  if not public.admin_guard('admin_create_poll') then return null; end if;
  select array_agg(left(trim(o), 60)) into v_opts from unnest(coalesce(p_options, '{}')) o where char_length(trim(o)) > 0;
  if coalesce(array_length(v_opts, 1), 0) < 2 or array_length(v_opts, 1) > 6 then
    raise exception 'Coloque de 2 a 6 opções.' using errcode = 'P0001';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 90) then raise exception 'Prazo inválido.' using errcode = 'P0001'; end if;
  insert into public.polls (question, community, closes_at)
    values (p_question, nullif(p_community, ''), case when p_days is null then null else now() + make_interval(days => p_days) end)
    returning id into v_id;
  for i in 1 .. array_length(v_opts, 1) loop
    insert into public.poll_options (poll_id, label, position) values (v_id, v_opts[i], i);
  end loop;
  if p_notify then perform public.admin_broadcast('Nova enquete: sua opinião conta!', left(trim(p_question), 300), '#/enquetes', 'todos'); end if;
  return v_id;
end $$;

-- view pública: resultados sempre visíveis; my_option mostra o voto de quem está logado
create or replace view public.polls_public as
select p.id, p.question, p.community, p.created_at, p.closes_at,
       (not p.closed and (p.closes_at is null or p.closes_at > now())) as is_open,
       (select count(*)::int from public.poll_votes v where v.poll_id = p.id) as total_votes,
       (select v.option_id from public.poll_votes v where v.poll_id = p.id and v.user_id = auth.uid()) as my_option,
       (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
                 'votes', (select count(*)::int from public.poll_votes v where v.option_id = o.id)) order by o.position), '[]'::jsonb)
          from public.poll_options o where o.poll_id = p.id) as options
from public.polls p;

alter table public.polls        enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes   enable row level security;
revoke all on public.polls, public.poll_options, public.poll_votes, public.polls_public from anon, authenticated;
grant select on public.polls_public to anon, authenticated;
grant select, update, delete on public.polls to authenticated;
grant select on public.poll_options to authenticated;
grant select, insert on public.poll_votes to authenticated;

drop policy if exists polls_admin_select on public.polls;
drop policy if exists polls_admin_update on public.polls;
drop policy if exists polls_admin_delete on public.polls;
create policy polls_admin_select on public.polls for select to authenticated using (public.is_admin());
create policy polls_admin_update on public.polls for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy polls_admin_delete on public.polls for delete to authenticated using (public.is_admin());
drop policy if exists poll_options_admin_select on public.poll_options;
create policy poll_options_admin_select on public.poll_options for select to authenticated using (public.is_admin());
drop policy if exists poll_votes_select on public.poll_votes;
drop policy if exists poll_votes_insert on public.poll_votes;
create policy poll_votes_select on public.poll_votes for select to authenticated using (user_id = (select auth.uid()));
create policy poll_votes_insert on public.poll_votes for insert to authenticated with check (user_id = (select auth.uid()));

revoke all on function public.polls_guard(), public.poll_votes_guard() from public, anon, authenticated;
revoke all on function public.admin_create_poll(text, text[], text, int, boolean) from public, anon;
grant execute on function public.admin_create_poll(text, text[], text, int, boolean) to authenticated;

-- =====================================================================
-- 22) EXTRAS DO ADMIN: profissional da semana, avisos agendados, sugestões, participação
-- =====================================================================

-- ---------- Profissional da semana ----------
create table if not exists public.spotlight (
  id         uuid primary key default gen_random_uuid(),
  worker_id  uuid not null references public.workers(id) on delete cascade,
  blurb      text not null check (char_length(trim(blurb)) between 5 and 200),
  starts_at  timestamptz not null default now(),
  ends_at    timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists spotlight_ends_idx on public.spotlight (ends_at desc);

create or replace function public.admin_set_spotlight(p_worker uuid, p_blurb text, p_days int default 7, p_notify boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text;
begin
  if not public.admin_guard('admin_set_spotlight') then return null; end if;
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'Prazo inválido.' using errcode = 'P0001'; end if;
  select full_name into v_name from public.workers where id = p_worker and status = 'approved';
  if v_name is null then raise exception 'Escolha um profissional aprovado.' using errcode = 'P0001'; end if;
  update public.spotlight set ends_at = now() where ends_at > now();
  insert into public.spotlight (worker_id, blurb, ends_at)
    values (p_worker, trim(p_blurb), now() + make_interval(days => p_days)) returning id into v_id;
  if p_notify then
    perform public.admin_broadcast('Profissional da semana: ' || left(v_name, 60), left(trim(p_blurb), 300), '#/profissional/' || p_worker::text, 'todos');
  end if;
  return v_id;
end $$;

create or replace function public.admin_clear_spotlight()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_clear_spotlight') then return; end if;
  update public.spotlight set ends_at = now() where ends_at > now();
end $$;

create or replace view public.spotlight_public as
select s.worker_id, s.blurb, s.ends_at
from public.spotlight s join public.workers w on w.id = s.worker_id and w.status = 'approved'
where s.starts_at <= now() and s.ends_at > now()
order by s.starts_at desc limit 1;

-- ---------- Avisos agendados ----------
create table if not exists public.scheduled_broadcasts (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(trim(title)) between 3 and 120),
  body       text check (char_length(body) <= 300),
  link       text,
  audience   text not null default 'todos' check (audience in ('todos','profissionais','clientes')),
  send_at    timestamptz not null,
  sent_at    timestamptz,
  sent_count int,
  created_at timestamptz not null default now()
);
create index if not exists scheduled_broadcasts_due_idx on public.scheduled_broadcasts (send_at) where sent_at is null;

create or replace function public.admin_schedule_broadcast(p_title text, p_body text, p_link text, p_audience text, p_send_at timestamptz)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.admin_guard('admin_schedule_broadcast') then return null; end if;
  if char_length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Escreva um título.' using errcode = 'P0001'; end if;
  if p_link is not null and p_link !~ '^#/[a-z0-9/?=&_-]*$' then raise exception 'Link inválido.' using errcode = 'P0001'; end if;
  if p_send_at is null or p_send_at < now() - interval '1 minute' or p_send_at > now() + interval '120 days' then
    raise exception 'Escolha um horário no futuro.' using errcode = 'P0001';
  end if;
  insert into public.scheduled_broadcasts (title, body, link, audience, send_at)
    values (trim(p_title), nullif(trim(coalesce(p_body, '')), ''), p_link, coalesce(p_audience, 'todos'), p_send_at) returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_list_scheduled()
returns setof public.scheduled_broadcasts language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_list_scheduled') then return; end if;
  return query select * from public.scheduled_broadcasts order by (sent_at is not null), send_at limit 50;
end $$;

create or replace function public.admin_cancel_scheduled(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_cancel_scheduled') then return; end if;
  delete from public.scheduled_broadcasts where id = p_id and sent_at is null;
end $$;

-- roda a cada 5 minutos (pg_cron): manda o que já passou do horário; sem sessão de admin
create or replace function public.run_scheduled_broadcasts()
returns int language plpgsql security definer set search_path = public as $$
declare s record; u record; n int; total int := 0;
begin
  for s in select * from public.scheduled_broadcasts where sent_at is null and send_at <= now() order by send_at limit 20 for update skip locked loop
    n := 0;
    for u in
      select au.id from auth.users au
      where not exists (select 1 from public.banned_users b where b.user_id = au.id)
        and (s.audience = 'todos'
          or (s.audience = 'profissionais' and exists (select 1 from public.workers w where w.user_id = au.id and w.status = 'approved'))
          or (s.audience = 'clientes' and not exists (select 1 from public.workers w where w.user_id = au.id)))
      limit 20000
    loop
      perform public.notify(u.id, 'broadcast', left(s.title, 120), left(coalesce(s.body, ''), 300), coalesce(s.link, '#/'));
      n := n + 1;
    end loop;
    update public.scheduled_broadcasts set sent_at = now(), sent_count = n where id = s.id;
    total := total + n;
  end loop;
  return total;
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('avisos-agendados', '*/5 * * * *', 'select public.run_scheduled_broadcasts()');
  end if;
end $$;

-- ---------- Caixa de sugestões ----------
create table if not exists public.suggestions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users(id) on delete set null,
  kind       text not null default 'ideia' check (kind in ('ideia','problema','elogio')),
  body       text not null check (char_length(trim(body)) between 5 and 500),
  status     text not null default 'new' check (status in ('new','read','done')),
  created_at timestamptz not null default now()
);
create index if not exists suggestions_status_idx on public.suggestions (status, created_at desc);

create or replace function public.send_suggestion(p_kind text, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'Entre na sua conta para enviar.' using errcode = 'P0001'; end if;
  if not public.has_name(v_uid) then raise exception 'Informe seu nome antes de enviar.' using errcode = 'P0001'; end if;
  perform public.assert_can_interact(v_uid);
  if char_length(trim(coalesce(p_body, ''))) < 5 then raise exception 'Escreva um pouco mais.' using errcode = 'P0001'; end if;
  if (select count(*) from public.suggestions where user_id = v_uid and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Você já enviou várias sugestões hoje. Tente amanhã.' using errcode = 'P0001';
  end if;
  insert into public.suggestions (user_id, kind, body)
    values (v_uid, case when p_kind in ('ideia','problema','elogio') then p_kind else 'ideia' end, left(trim(p_body), 500)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.admin_list_suggestions(p_status text default null)
returns table (id uuid, kind text, body text, status text, created_at timestamptz, author text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_list_suggestions') then return; end if;
  return query
    select s.id, s.kind, s.body, s.status, s.created_at,
           coalesce((select p.display_name from public.profiles p where p.user_id = s.user_id),
                    (select w.full_name from public.workers w where w.user_id = s.user_id), 'Anônimo')
    from public.suggestions s
    where p_status is null or s.status = p_status
    order by (s.status = 'new') desc, s.created_at desc limit 100;
end $$;

create or replace function public.admin_set_suggestion(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_set_suggestion') then return; end if;
  if p_status not in ('new','read','done') then raise exception 'Status inválido.' using errcode = 'P0001'; end if;
  update public.suggestions set status = p_status where id = p_id;
end $$;

-- ---------- Participação (enquetes, sugestões, novos cadastros) ----------
create or replace function public.admin_engagement()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_engagement') then return null; end if;
  return jsonb_build_object(
    'polls_open', (select count(*) from public.polls p where not p.closed and (p.closes_at is null or p.closes_at > now())),
    'votes_7d', (select count(*) from public.poll_votes where created_at > now() - interval '7 days'),
    'votes_total', (select count(*) from public.poll_votes),
    'suggestions_new', (select count(*) from public.suggestions where status = 'new'),
    'signups_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'signups_prev_7d', (select count(*) from auth.users where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days'),
    'scheduled_pending', (select count(*) from public.scheduled_broadcasts where sent_at is null),
    'spotlight_worker', (select worker_id from public.spotlight_public));
end $$;

alter table public.spotlight enable row level security;
alter table public.scheduled_broadcasts enable row level security;
alter table public.suggestions enable row level security;
revoke all on public.spotlight, public.scheduled_broadcasts, public.suggestions, public.spotlight_public from anon, authenticated;
grant select on public.spotlight_public to anon, authenticated;

revoke all on function public.admin_set_spotlight(uuid, text, int, boolean), public.admin_clear_spotlight(),
  public.admin_schedule_broadcast(text, text, text, text, timestamptz), public.admin_list_scheduled(), public.admin_cancel_scheduled(uuid),
  public.run_scheduled_broadcasts(), public.send_suggestion(text, text), public.admin_list_suggestions(text),
  public.admin_set_suggestion(uuid, text), public.admin_engagement() from public, anon, authenticated;
grant execute on function public.admin_set_spotlight(uuid, text, int, boolean), public.admin_clear_spotlight(),
  public.admin_schedule_broadcast(text, text, text, text, timestamptz), public.admin_list_scheduled(), public.admin_cancel_scheduled(uuid),
  public.send_suggestion(text, text), public.admin_list_suggestions(text), public.admin_set_suggestion(uuid, text), public.admin_engagement() to authenticated;

-- =====================================================================
-- 23) NOVIDADES DO ADMINISTRADOR: todo mundo já "segue" o ADM e recebe aviso a cada novidade
-- =====================================================================
create table if not exists public.admin_news (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(trim(title)) between 3 and 120),
  body       text not null default '' check (char_length(body) <= 1500),
  link       text check (link is null or link ~ '^#/[a-z0-9/?=&_-]*$'),
  created_at timestamptz not null default now()
);
create index if not exists admin_news_created_idx on public.admin_news (created_at desc);

-- quem deixou de seguir o ADM (todos começam seguindo; só entra aqui quem pedir)
create table if not exists public.news_optout (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.admin_post_news(p_title text, p_body text default '', p_link text default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_id uuid; u record; n int := 0;
begin
  if not public.admin_guard('admin_post_news') then return null; end if;
  if char_length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Escreva um título.' using errcode = 'P0001'; end if;
  if nullif(trim(p_link), '') is not null and p_link !~ '^#/[a-z0-9/?=&_-]*$' then raise exception 'Link inválido.' using errcode = 'P0001'; end if;
  insert into public.admin_news (title, body, link) values (trim(p_title), left(trim(coalesce(p_body, '')), 1500), nullif(trim(p_link), '')) returning id into v_id;
  for u in
    select au.id from auth.users au
    where not exists (select 1 from public.banned_users b where b.user_id = au.id)
      and not exists (select 1 from public.news_optout o where o.user_id = au.id)
    limit 20000
  loop
    perform public.notify(u.id, 'news', left(trim(p_title), 120), left(coalesce(nullif(trim(p_body), ''), 'Toque para ver a novidade.'), 300), '#/novidades');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.admin_delete_news(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.admin_guard('admin_delete_news') then return; end if;
  delete from public.admin_news where id = p_id;
end $$;

create or replace function public.set_news_follow(p_follow boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Entre na sua conta.' using errcode = 'P0001'; end if;
  if p_follow then delete from public.news_optout where user_id = v_uid;
  else insert into public.news_optout (user_id) values (v_uid) on conflict do nothing; end if;
  return p_follow;
end $$;

create or replace function public.my_news_follow()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and not exists (select 1 from public.news_optout where user_id = auth.uid());
$$;

create or replace view public.admin_news_public as
select id, title, body, link, created_at from public.admin_news;

alter table public.admin_news enable row level security;
alter table public.news_optout enable row level security;
revoke all on public.admin_news, public.news_optout, public.admin_news_public from anon, authenticated;
grant select on public.admin_news_public to anon, authenticated;

revoke all on function public.admin_post_news(text, text, text), public.admin_delete_news(uuid), public.set_news_follow(boolean), public.my_news_follow() from public, anon, authenticated;
grant execute on function public.admin_post_news(text, text, text), public.admin_delete_news(uuid), public.set_news_follow(boolean), public.my_news_follow() to authenticated;
grant execute on function public.my_news_follow() to anon;

-- Vídeos curtos por link

-- =====================================================================
-- VÍDEOS CURTOS POR LINK (YouTube Shorts, Reels, TikTok, Facebook)
-- O vídeo NÃO é guardado aqui: só o tipo e o identificador, e o app toca o
-- player oficial da plataforma. Nada ocupa o armazenamento do Supabase.
-- =====================================================================
alter table public.posts add column if not exists video_provider text;
alter table public.posts add column if not exists video_ref text;
alter table public.posts drop constraint if exists posts_video_chk;
alter table public.posts add constraint posts_video_chk check (
  (video_provider is null and video_ref is null)
  or (video_provider = 'youtube'   and video_ref ~ '^[A-Za-z0-9_-]{11}$')
  or (video_provider = 'tiktok'    and video_ref ~ '^[0-9]{8,25}$')
  or (video_provider = 'instagram' and video_ref ~ '^[A-Za-z0-9_-]{5,20}$')
  or (video_provider = 'facebook'  and char_length(video_ref) <= 300
      and video_ref ~ '^https://(www\.|web\.|m\.)?facebook\.com/[A-Za-z0-9._~:/?#@!$&()*+,;=%-]+$')
);
-- uma publicação pode ser só um vídeo (sem texto e sem foto)
alter table public.posts drop constraint if exists posts_check;
alter table public.posts drop constraint if exists posts_content_chk;
alter table public.posts add constraint posts_content_chk check (
  char_length(trim(body)) > 0 or cardinality(photos) > 0 or video_ref is not null);
create index if not exists posts_video_idx on public.posts (created_at desc) where video_ref is not null;

-- novas colunas entram no FIM da view (regra do Postgres para "create or replace view")
create or replace view public.posts_public as
select po.id, po.worker_id, po.body, po.photos, po.created_at,
       w.full_name as worker_name, w.photo_path as worker_photo, w.profession as worker_profession,
       w.community as worker_community, coalesce(w.vip_until > now(), false) as worker_vip,
       (select count(*)::int from public.post_likes l where l.post_id = po.id) as likes_count,
       (select count(*)::int from public.post_comments c where c.post_id = po.id) as comments_count,
       exists (select 1 from public.post_likes l where l.post_id = po.id and l.user_id = auth.uid()) as liked_by_me,
       (po.author_id = auth.uid()) as is_mine,
       exists (select 1 from public.follows f where f.worker_id = po.worker_id and f.follower_id = auth.uid()) as following_author,
       po.views as views_count,
       (coalesce(w.vip_until > now(), false) and po.created_at > now() - interval '7 days') as vip_boost,
       po.video_provider, po.video_ref
from public.posts po
join public.workers w on w.id = po.worker_id and w.status = 'approved'
where not exists (select 1 from public.user_blocks ub where ub.blocker_id = auth.uid() and ub.blocked_id = po.author_id);

-- recria a função da ordem "Aleatórias" para acompanhar as colunas novas
create or replace function public.feed_random(p_seed text, p_limit int default 15, p_offset int default 0, p_workers uuid[] default null)
returns setof public.posts_public
language sql stable set search_path = public as $$
  select * from public.posts_public p
  where p_workers is null or p.worker_id = any (p_workers)
  order by p.vip_boost desc,
           (('x' || substr(md5(p.id::text || coalesce(p_seed, '')), 1, 8))::bit(32)::bigint / 4294967295.0)
             + exp(-extract(epoch from (now() - p.created_at)) / 604800.0) desc,
           p.created_at desc
  limit least(greatest(coalesce(p_limit, 15), 1), 50) offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.feed_random(text, int, int, uuid[]) from public, anon, authenticated;
grant execute on function public.feed_random(text, int, int, uuid[]) to anon, authenticated;

-- ===== Todos seguem o perfil do dono (auto-follow) =====
create or replace function public.owner_worker_id() returns uuid
language sql stable security definer set search_path = public as $$
  select w.id from public.admins a join public.workers w on w.user_id = a.user_id
  order by a.created_at limit 1
$$;
revoke all on function public.owner_worker_id() from public, anon, authenticated;

create or replace function public.auto_follow_owner() returns trigger
language plpgsql security definer set search_path = public as $$
declare o uuid := public.owner_worker_id();
begin
  if o is not null and new.id is distinct from (select user_id from public.workers where id = o) then
    insert into public.follows (follower_id, worker_id) values (new.id, o) on conflict do nothing;
  end if;
  return new;
exception when others then
  return new; -- nunca impede o cadastro
end $$;
revoke all on function public.auto_follow_owner() from public, anon, authenticated;
drop trigger if exists auto_follow_owner_trg on auth.users;
create trigger auto_follow_owner_trg after insert on auth.users
  for each row execute function public.auto_follow_owner();

create or replace function public.follows_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if new.worker_id = public.owner_worker_id() then return null; end if;
  select name into v_name from public.person(new.follower_id);
  perform public.notify(public.worker_owner(new.worker_id), 'follow', v_name || ' começou a seguir você', null, '#/minha-conta');
  return null;
end $$;

create or replace function public.owner_follow_backfill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and new.id = public.owner_worker_id() then
    insert into public.follows (follower_id, worker_id)
    select u.id, new.id from auth.users u
    where u.id is distinct from new.user_id
      and not exists (select 1 from public.banned_users b where b.user_id = u.id)
    on conflict do nothing;
  end if;
  return null;
exception when others then
  return null;
end $$;
revoke all on function public.owner_follow_backfill() from public, anon, authenticated;
drop trigger if exists owner_follow_backfill_trg on public.workers;
create trigger owner_follow_backfill_trg after insert or update of status on public.workers
  for each row execute function public.owner_follow_backfill();

-- ===== Favoritos =====
create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  worker_id uuid not null references public.workers(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, worker_id)
);
alter table public.favorites enable row level security;
drop policy if exists favorites_select on public.favorites;
drop policy if exists favorites_insert on public.favorites;
drop policy if exists favorites_delete on public.favorites;
create policy favorites_select on public.favorites for select to authenticated using (user_id = (select auth.uid()));
create policy favorites_insert on public.favorites for insert to authenticated
  with check (user_id = (select auth.uid()) and public.worker_is_public(worker_id)
    and (select count(*) from public.favorites f where f.user_id = (select auth.uid())) < 200);
create policy favorites_delete on public.favorites for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.favorites from anon;
grant select, insert, delete on public.favorites to authenticated;
create index if not exists favorites_worker_idx on public.favorites (worker_id);

-- ===== Aparelhos do app Android (FCM) =====
create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique check (char_length(token) between 20 and 4096),
  platform text not null default 'android',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists device_tokens_user_idx on public.device_tokens (user_id);
alter table public.device_tokens enable row level security;
revoke all on public.device_tokens from anon, authenticated;
create or replace function public.save_device_token(p_token text, p_platform text default 'android')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Não autenticado.' using errcode = '42501'; end if;
  insert into public.device_tokens (user_id, token, platform) values (auth.uid(), p_token, coalesce(p_platform, 'android'))
  on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
  delete from public.device_tokens where user_id = auth.uid() and id not in (
    select id from public.device_tokens where user_id = auth.uid() order by updated_at desc limit 10);
end $$;
revoke all on function public.save_device_token(text, text) from public, anon;
grant execute on function public.save_device_token(text, text) to authenticated;
create or replace function public.remove_device_token(p_token text)
returns void language sql security definer set search_path = public as $$
  delete from public.device_tokens where token = p_token and user_id = auth.uid();
$$;
revoke all on function public.remove_device_token(text) from public, anon;
grant execute on function public.remove_device_token(text) to authenticated;
create or replace function public.get_push_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from private.settings
  where key in ('push_secret', 'vapid_public', 'vapid_private', 'vapid_subject', 'backup_secret', 'fcm_service_account');
$$;
