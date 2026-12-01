-- Testes de segurança (RLS), regras de negócio e pesquisa — rodam em PostgreSQL local.
-- Qualquer falha lança exceção e interrompe o script (ON_ERROR_STOP).
\set ON_ERROR_STOP on
\set QUIET on

create schema if not exists tst;
grant usage on schema tst to public;
create or replace function tst.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  reset role; set local role anon;
end $$;

create or replace function tst.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  reset role; set local role authenticated;
end $$;

create or replace function tst.as_root() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  reset role;
end $$;

create or replace function tst.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALHOU: %', label; end if;
  raise notice 'ok  - %', label;
end $$;

-- executa SQL e exige que dê erro (permissão, constraint ou RLS)
create or replace function tst.denied(q text, label text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'ok  - % (bloqueado: %)', label, sqlerrm;
    return;
  end;
  raise exception 'FALHOU (deveria bloquear): %', label;
end $$;

-- executa DML e exige 0 linhas afetadas (RLS filtra silenciosamente)
create or replace function tst.zero_rows(q text, label text) returns void language plpgsql as $$
declare n int;
begin
  execute q; get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU (% linhas afetadas): %', n, label; end if;
  raise notice 'ok  - % (0 linhas)', label;
end $$;

begin;
select tst.as_root();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'ana@teste.local'),
  ('00000000-0000-0000-0000-00000000000b', 'admin@teste.local'),
  ('00000000-0000-0000-0000-00000000000c', 'carlos@teste.local');
insert into public.admins (user_id) values ('00000000-0000-0000-0000-00000000000b');

-- ======================= 1. Anônimo =======================
do $t$ begin
  perform tst.ok((select count(*) from categories) = 5, 'seed: 5 categorias');
  perform tst.ok((select count(*) from professions) = 29, 'seed: 29 profissões');
  perform tst.as_anon();
  perform tst.ok((select count(*) from categories) = 5, 'anon lê categorias');
  perform tst.denied('select * from workers', 'anon NÃO lê tabela workers');
  perform tst.denied('select * from admins', 'anon NÃO lê admins');
  perform tst.denied('select * from events', 'anon NÃO lê events');
  perform tst.denied('select * from reports', 'anon NÃO lê denúncias');
  perform tst.denied($q$insert into workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
     values ('00000000-0000-0000-0000-00000000000a','Fulano de Tal','Pedreiro','Centro','{Centro}','Faço reformas em geral','5593999999999')$q$,
     'anon NÃO cadastra profissional');
  perform tst.denied('select * from admin_stats()', 'anon NÃO executa admin_stats');
  perform tst.denied('select * from my_stats()', 'anon NÃO executa my_stats');
  perform tst.denied($q$insert into categories (slug,name) values ('hack','Hack')$q$, 'anon NÃO cria categoria');
  perform tst.as_root();
end $t$;

-- ======================= 2. Cadastro =======================
do $t$
declare
  ana uuid := '00000000-0000-0000-0000-00000000000a';
  car uuid := '00000000-0000-0000-0000-00000000000c';
  cat_con uuid; cat_bel uuid; wid uuid;
begin
  select id into cat_con from categories where slug = 'construcao';
  select id into cat_bel from categories where slug = 'beleza';

  perform tst.as_user(ana);
  insert into workers (user_id, full_name, profession, category_id, community, serves_communities, description, services, whatsapp, status, featured)
  values (ana, '  Ana Souza  ', 'Pedreiro', cat_con, 'Centro', '{Centro,Japiim}',
          'Faço reformas, muros e acabamentos com capricho.', '{Reboco,Muro,Piso}', '5593991234567', 'approved', true)
  returning id into wid;
  perform tst.ok((select status from workers where id = wid) = 'pending', 'cadastro novo sempre entra como pending');
  perform tst.ok((select featured from workers where id = wid) = false, 'trabalhador NÃO se destaca sozinho');
  perform tst.ok((select full_name from workers where id = wid) = 'Ana Souza', 'nome é aparado (trim)');
  perform tst.denied($q$insert into workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
     values ('00000000-0000-0000-0000-00000000000a','Ana Segunda','Pintor','Centro','{Centro}','Pinto casas e muros','5593988887777')$q$,
     'um cadastro por conta (unique user_id)');

  perform tst.as_user(car);
  perform tst.denied($q$insert into workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
     values ('00000000-0000-0000-0000-00000000000c','Carlos Lima','Barbeiro','Centro','{Centro}','Corte masculino e barba','93999999999')$q$,
     'WhatsApp sem 55 é rejeitado');
  perform tst.denied($q$insert into workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
     values ('00000000-0000-0000-0000-00000000000c','Carlos Lima','Barbeiro','Centro','{Centro}','Corte masculino e barba','559388887777')$q$,
     'WhatsApp sem 9 inicial é rejeitado');
  perform tst.denied($q$insert into workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
     values ('00000000-0000-0000-0000-00000000000c','Carlos Lima','Barbeiro','Belterra','{Centro}','Corte masculino e barba','5593988887777')$q$,
     'comunidade inválida é rejeitada');
  perform tst.denied($q$insert into workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
     values ('00000000-0000-0000-0000-00000000000c','Carlos Lima','Barbeiro','Centro','{}','Corte masculino e barba','5593988887777')$q$,
     'precisa atender em ao menos 1 comunidade');
  perform tst.denied($q$insert into workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
     values ('00000000-0000-0000-0000-00000000000a','Carlos Lima','Barbeiro','Centro','{Centro}','Corte masculino e barba','5593988887777')$q$,
     'Carlos NÃO cadastra em nome de outro usuário');
  insert into workers (user_id, full_name, profession, category_id, community, serves_communities, description, services, whatsapp)
  values (car, 'Carlos Lima', 'Barbeiro', cat_bel, 'Flores', '{"Flores"}', 'Corte masculino, barba e sobrancelha.', '{Corte,Barba}', '5593988887777');
  perform tst.as_root();
end $t$;

-- ======================= 3. Pendentes são invisíveis / isolamento =======================
do $t$
declare
  car uuid := '00000000-0000-0000-0000-00000000000c';
  wana uuid; wcar uuid;
begin
  select id into wana from workers where user_id = '00000000-0000-0000-0000-00000000000a';
  select id into wcar from workers where user_id = car;

  perform tst.as_anon();
  perform tst.ok((select count(*) from workers_public) = 0, 'pendentes NÃO aparecem na view pública');
  perform tst.ok((select count(*) from search_workers()) = 0, 'pendentes NÃO aparecem na pesquisa');

  perform tst.as_user(car);
  perform tst.ok((select count(*) from workers) = 1, 'Carlos só enxerga o próprio cadastro');
  perform tst.zero_rows(format($q$update workers set description = 'invadido pelo carlos!!' where id = %L$q$, wana), 'Carlos NÃO edita cadastro da Ana');
  perform tst.zero_rows(format($q$delete from workers where id = %L$q$, wana), 'Carlos NÃO exclui cadastro da Ana');
  update workers set status = 'approved', featured = true where id = wcar;
  perform tst.ok((select status from workers where id = wcar) = 'pending', 'Carlos NÃO consegue se aprovar (trigger)');
  perform tst.ok((select featured from workers where id = wcar) = false, 'Carlos NÃO consegue se destacar (trigger)');
  perform tst.ok((select admin_stats()) is null, 'trabalhador comum NÃO recebe dados do admin_stats');
  perform tst.as_root();
  perform tst.ok((select count(*) from security_events where kind = 'acesso_admin_negado') >= 1, 'tentativa de usar função de admin fica registrada');
  perform tst.ok((select count(*) from security_events where kind = 'tentativa_alterar_campos_protegidos') >= 1, 'tentativa de se aprovar/destacar fica registrada');
  perform tst.as_user(car);
  perform tst.denied($q$insert into admins (user_id) values ('00000000-0000-0000-0000-00000000000c')$q$, 'Carlos NÃO vira admin');
  perform tst.denied($q$insert into categories (slug,name) values ('hack','Hack')$q$, 'trabalhador NÃO cria categoria');
  perform tst.as_root();
end $t$;

-- ======================= 4. Administrador =======================
do $t$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000b';
  wana uuid; wcar uuid; j jsonb;
begin
  select id into wana from workers where user_id = '00000000-0000-0000-0000-00000000000a';
  select id into wcar from workers where user_id = '00000000-0000-0000-0000-00000000000c';

  perform tst.as_user(adm);
  perform tst.ok((select count(*) from workers) = 2, 'admin enxerga todos os cadastros');
  update workers set status = 'approved' where id = wana;
  perform tst.ok((select approved_at is not null from workers where id = wana), 'aprovação grava approved_at');
  update workers set featured = true where id = wana;
  perform tst.ok((select featured from workers where id = wana), 'admin destaca profissional');
  update workers set status = 'rejected', rejection_reason = 'Foto inadequada' where id = wcar;
  perform tst.ok((select status from workers where id = wcar) = 'rejected', 'admin rejeita com motivo');
  perform tst.ok((select count(*) from admins) = 1, 'admin lê tabela admins (só a própria linha)');
  insert into categories (slug, name, icon, sort_order) values ('saude', 'Saúde', 'heart', 6);
  perform tst.ok((select count(*) from categories) = 6, 'admin cria categoria');
  update categories set active = false where slug = 'saude';
  perform tst.as_root();
end $t$;

-- ======================= 5. Público vê só aprovados =======================
do $t$
declare j jsonb;
begin
  perform tst.as_anon();
  perform tst.ok((select count(*) from workers_public) = 1, 'público vê somente aprovados (1)');
  perform tst.ok((select count(*) from categories) = 5, 'categoria inativa fica oculta para o público');
  select to_jsonb(w) into j from workers_public w limit 1;
  perform tst.ok(not (j ? 'user_id') and not (j ? 'status') and not (j ? 'rejection_reason'),
    'view pública não expõe user_id/status/motivo');
  perform tst.ok(j->>'whatsapp' = '5593991234567', 'view pública traz o WhatsApp individual do profissional');
  perform tst.as_root();
end $t$;

-- ======================= 6. Pesquisa =======================
do $t$
declare
  adm uuid := '00000000-0000-0000-0000-00000000000b';
  car uuid := '00000000-0000-0000-0000-00000000000c';
  wcar uuid; cat_con uuid;
begin
  select id into wcar from workers where user_id = car;
  -- Carlos corrige e reenvia; admin aprova
  perform tst.as_user(car);
  update workers set description = 'Corte masculino, barba e sobrancelha. Atendo em domicílio.' where id = wcar;
  perform tst.ok((select status from workers where id = wcar) = 'pending', 'rejeitado que edita volta para pending');
  perform tst.ok((select rejection_reason from workers where id = wcar) is null, 'motivo limpo ao reenviar');
  perform tst.as_user(adm);
  update workers set status = 'approved' where id = wcar;
  perform tst.as_anon();

  perform tst.ok((select count(*) from search_workers()) = 2, 'pesquisa sem filtro lista os 2 aprovados');
  perform tst.ok((select count(*) from search_workers(array['pedreiro'])) = 1, 'busca "pedreiro"');
  perform tst.ok((select count(*) from search_workers(array['pedréiro'])) = 1, 'busca com acento');
  perform tst.ok((select count(*) from search_workers(array['PEDREIRO'])) = 1, 'busca MAIÚSCULA');
  perform tst.ok((select count(*) from search_workers(array['barbeiro'])) = 1, 'busca "barbeiro"');
  perform tst.ok((select count(*) from search_workers(array['reboco'])) = 1, 'busca dentro dos serviços');
  perform tst.ok((select count(*) from search_workers(array['eletricista'])) = 0, 'busca sem resultado');
  perform tst.ok((select count(*) from search_workers(array['100%'])) = 0, 'curinga % não vaza resultados');
  perform tst.ok((select count(*) from search_workers(p_community => 'Japiim')) = 1, 'comunidade: atende em Japiim (Ana)');
  perform tst.ok((select count(*) from search_workers(p_community => 'Centro')) = 1, 'comunidade: Centro');
  perform tst.ok((select count(*) from search_workers(p_community => 'Flores')) = 1, 'comunidade: Flores (Carlos mora)');
  perform tst.ok((select count(*) from search_workers(p_category => 'beleza')) = 1, 'filtro categoria beleza');
  perform tst.ok((select count(*) from search_workers(p_profession => 'barbeiro')) = 1, 'filtro profissão');
  perform tst.ok((select count(*) from search_workers(p_service => 'muro')) = 1, 'filtro serviço oferecido');
  perform tst.ok((select count(*) from search_workers(array['barbeiro'], p_community => 'Centro')) = 0, 'combinação de filtros');
  perform tst.ok((select full_name from search_workers() limit 1) = 'Ana Souza', 'destaque aparece primeiro');
  perform tst.as_root();
  update workers set approved_at = now() - interval '1 day' where full_name = 'Ana Souza';
  perform tst.as_anon();
  perform tst.ok((select full_name from search_workers(p_sort => 'recent') limit 1) = 'Carlos Lima', 'ordenação "recentes" ignora destaque');
  perform tst.ok((select count(*) from search_workers(p_featured => true)) = 1, 'filtro somente destaques');
  perform tst.ok((select count(*) from search_workers(p_limit => 1)) = 1 and (select count(*) from search_workers(p_limit => 1, p_offset => 1)) = 1, 'paginação limit/offset');
  perform tst.as_root();
end $t$;

-- ======================= 7. Edição de perfil aprovado =======================
do $t$
declare ana uuid := '00000000-0000-0000-0000-00000000000a'; wana uuid;
begin
  select id into wana from workers where user_id = ana;
  perform tst.as_user(ana);
  update workers set description = 'Nova descrição da Ana, mais completa.' where id = wana;
  perform tst.ok((select status from workers where id = wana) = 'approved', 'editar descrição mantém aprovado');
  update workers set whatsapp = '5593977776666' where id = wana;
  perform tst.ok((select status from workers where id = wana) = 'pending', 'trocar WhatsApp exige nova aprovação');
  perform tst.ok((select featured from workers where id = wana) = false, 'ao voltar para pending perde o destaque');
  perform tst.as_anon();
  perform tst.ok((select count(*) from workers_public) = 1, 'Ana some do público até ser reaprovada');
  perform tst.as_user('00000000-0000-0000-0000-00000000000b');
  update workers set status = 'approved' where id = wana;
  perform tst.as_root();
end $t$;

-- ======================= 8. Galeria =======================
do $t$
declare
  ana uuid := '00000000-0000-0000-0000-00000000000a';
  car uuid := '00000000-0000-0000-0000-00000000000c';
  wana uuid; i int;
begin
  select id into wana from workers where user_id = ana;
  perform tst.as_user(car);
  perform tst.denied(format($q$insert into worker_photos (worker_id, path) values (%L, 'x/y.jpg')$q$, wana), 'Carlos NÃO adiciona foto na galeria da Ana');
  perform tst.as_user(ana);
  for i in 1..12 loop
    insert into worker_photos (worker_id, path, sort_order) values (wana, 'ana/foto' || i || '.jpg', i);
  end loop;
  perform tst.denied(format($q$insert into worker_photos (worker_id, path) values (%L, 'ana/foto13.jpg')$q$, wana), 'limite de 12 fotos');
  perform tst.as_anon();
  perform tst.ok((select count(*) from worker_photos) = 12, 'público vê galeria de aprovados');
  perform tst.ok((select cardinality(gallery) from workers_public where id = wana) = 12, 'view traz a galeria');
  perform tst.denied(format($q$delete from worker_photos where worker_id = %L$q$, wana), 'anon NÃO apaga fotos');
  perform tst.as_user(car);
  perform tst.zero_rows(format($q$delete from worker_photos where worker_id = %L$q$, wana), 'Carlos NÃO apaga fotos da Ana');
  perform tst.as_root();
end $t$;

-- ======================= 9. Denúncias, eventos e estatísticas =======================
do $t$
declare
  ana uuid := '00000000-0000-0000-0000-00000000000a';
  adm uuid := '00000000-0000-0000-0000-00000000000b';
  wana uuid; j jsonb;
begin
  select id into wana from workers where user_id = ana;
  perform tst.as_anon();
  insert into reports (worker_id, reason, details) values (wana, 'golpe', 'Pediu dinheiro adiantado');
  perform tst.ok(true, 'anon cria denúncia');
  perform tst.denied(format($q$insert into reports (worker_id, reason, status) values (%L, 'golpe', 'resolved')$q$, wana), 'anon NÃO cria denúncia já resolvida');
  perform tst.denied(format($q$insert into reports (worker_id, reason) values (%L, 'xingamento')$q$, wana), 'motivo inválido é rejeitado');
  perform tst.denied($q$select * from reports$q$, 'anon NÃO lê denúncias');
  perform tst.as_user(ana);
  perform tst.ok((select count(*) from reports) = 0, 'a denunciada NÃO vê denúncias contra si');
  perform tst.as_anon();
  perform track_event('visit');
  perform track_event('search', null, 'Centro', 'pedreiro');
  perform track_event('profile_view', wana);
  perform track_event('profile_view', wana);
  perform track_event('whatsapp_click', wana);
  perform track_event('hack');
  perform track_event('profile_view', gen_random_uuid());
  perform tst.as_root();
  perform tst.ok((select count(*) from events) = 5, 'eventos registrados (inválidos ignorados)');

  perform tst.as_user(ana);
  select my_stats() into j;
  perform tst.ok((j->>'profile_views_30d')::int = 2 and (j->>'whatsapp_clicks_30d')::int = 1, 'my_stats da Ana: 2 views, 1 clique');

  perform tst.as_user(adm);
  select admin_stats() into j;
  perform tst.ok((j->'workers'->>'approved')::int = 2, 'admin_stats: 2 aprovados');
  perform tst.ok((j->>'reports_open')::int = 1, 'admin_stats: 1 denúncia aberta');
  perform tst.ok((j->'events_30d'->>'visit')::int = 1, 'admin_stats: 1 visita');
  perform tst.ok(jsonb_array_length(j->'daily') = 14, 'admin_stats: série de 14 dias');
  perform tst.ok(j->'top_searches'->0->>'term' = 'pedreiro', 'admin_stats: busca mais feita');
  perform tst.ok((select count(*) from reports) = 1, 'admin lê denúncias');
  update reports set status = 'resolved', admin_note = 'Verificado' where status = 'open';
  perform tst.ok((select count(*) from reports where status='resolved') = 1, 'admin resolve denúncia');
  perform tst.as_root();
end $t$;

-- ======================= 10. Exclusão =======================
do $t$
declare ana uuid := '00000000-0000-0000-0000-00000000000a'; adm uuid := '00000000-0000-0000-0000-00000000000b';
begin
  perform tst.as_user(ana);
  delete from workers where user_id = ana;
  perform tst.ok((select count(*) from workers) = 0, 'trabalhador exclui o próprio cadastro');
  perform tst.as_user(adm);
  delete from workers;
  perform tst.ok((select count(*) from workers) = 0, 'admin exclui cadastros');
  perform tst.ok((select count(*) from worker_photos) = 0, 'fotos removidas em cascata');
  perform tst.as_root();
end $t$;

-- ======================= 11. Excluir a própria conta =======================
do $t$
declare ana uuid := '00000000-0000-0000-0000-00000000000a'; car uuid := '00000000-0000-0000-0000-00000000000c';
begin
  perform tst.as_root();
  insert into public.workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
  values (ana, 'Ana Souza', 'Pedreiro', 'Centro', '{Centro}', 'Faço reformas em geral com capricho', '5593991234567');
  perform tst.as_anon();
  perform tst.denied('select public.delete_my_account()', 'visitante NAO executa delete_my_account');
  perform tst.as_user(car);
  perform public.delete_my_account();
  perform tst.as_root();
  perform tst.ok((select count(*) from auth.users where id = car) = 0, 'delete_my_account apaga o usuario que chamou');
  perform tst.ok((select count(*) from auth.users where id = ana) = 1 and (select count(*) from public.workers where user_id = ana) = 1, 'nao afeta outros usuarios');
  perform tst.as_user(ana);
  perform public.delete_my_account();
  perform tst.as_root();
  perform tst.ok((select count(*) from public.workers where user_id = ana) = 0, 'cadastro apagado em cascata junto com a conta');
end $t$;

rollback;
\echo
\echo '*** TODOS OS TESTES DE BANCO PASSARAM ***'
