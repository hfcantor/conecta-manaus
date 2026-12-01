-- Testes da interação: pedidos, status 24h, mural, conquistas, denúncia dos novos conteúdos.
\set ON_ERROR_STOP on
\set QUIET on
begin;
select tst.as_root();

insert into auth.users (id, email) values
  ('50000000-0000-0000-0000-00000000000a', 'pro@i.local'),
  ('50000000-0000-0000-0000-00000000000b', 'cli@i.local'),
  ('50000000-0000-0000-0000-00000000000c', 'out@i.local'),
  ('50000000-0000-0000-0000-00000000000d', 'pro2@i.local'),
  ('50000000-0000-0000-0000-0000000000ad', 'adm@i.local');
insert into public.admins (user_id) values ('50000000-0000-0000-0000-0000000000ad');
insert into public.categories (id, slug, name, icon, sort_order) values
  ('60000000-0000-0000-0000-000000000001', 'obras-i', 'Obras I', 'hammer', 1),
  ('60000000-0000-0000-0000-000000000002', 'beleza-i', 'Beleza I', 'scissors', 2);
insert into public.workers (id, user_id, full_name, profession, category_id, community, serves_communities, description, whatsapp, status)
values ('70000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-00000000000a', 'Paulo Pedreiro', 'Pedreiro', '60000000-0000-0000-0000-000000000001',
        'Centro', array['Centro','Compensa'], 'Faço reformas e construção em geral na região toda', '5593991110000', 'approved'),
       ('70000000-0000-0000-0000-00000000000d', '50000000-0000-0000-0000-00000000000d', 'Dora Cabeleireira', 'Cabeleireira', '60000000-0000-0000-0000-000000000002',
        'Centro', array['Centro'], 'Corte, escova e coloração em domicílio', '5593991220000', 'approved');
insert into public.terms_acceptance (user_id, version) select id, '2026-11' from auth.users where email like '%@i.local';
insert into public.profiles (user_id, display_name) values ('50000000-0000-0000-0000-00000000000b', 'Bia Cliente'), ('50000000-0000-0000-0000-00000000000c', 'Caio Outro');

do $t$
declare
  pro uuid := '50000000-0000-0000-0000-00000000000a'; cli uuid := '50000000-0000-0000-0000-00000000000b';
  out_ uuid := '50000000-0000-0000-0000-00000000000c'; pro2 uuid := '50000000-0000-0000-0000-00000000000d';
  adm uuid := '50000000-0000-0000-0000-0000000000ad';
  wp uuid := '70000000-0000-0000-0000-00000000000a'; wd uuid := '70000000-0000-0000-0000-00000000000d';
  v_req uuid; v_st uuid; v_mu uuid; v_cm uuid; n int; j jsonb;
begin
  -- ===== anônimo =====
  perform tst.as_anon();
  perform tst.ok((select count(*) from requests_public) = 0, 'anon lê requests_public');
  perform tst.ok((select count(*) from statuses_public) = 0, 'anon lê statuses_public');
  perform tst.ok((select count(*) from mural_public) = 0, 'anon lê mural_public');
  perform tst.denied('select * from requests', 'anon NÃO lê requests');
  perform tst.denied('select * from request_replies_public', 'anon NÃO lê respostas');
  perform tst.denied($$insert into mural_posts (author_id, kind, community, body) values (gen_random_uuid(), 'aviso', 'Centro', 'teste de aviso')$$, 'anon NÃO publica no mural');

  -- ===== pedido =====
  perform tst.as_user(cli);
  insert into requests (category_id, community, title, body) values ('60000000-0000-0000-0000-000000000001', 'Compensa', 'Preciso de um pedreiro', 'Reformar o banheiro') returning id into v_req;
  perform tst.ok((select count(*) from requests_public where id = v_req and is_mine) = 1, 'cliente vê o próprio pedido');
  perform tst.ok((select author_name from requests_public where id = v_req) = 'Bia', 'pedido mostra só o primeiro nome');
  perform tst.denied($$insert into requests (category_id, community, title) values (null, 'Centro', 'x')$$, 'título curto recusado');
  perform tst.as_root();
  perform tst.ok((select count(*) from notifications where user_id = pro and type = 'request') = 1, 'pedreiro da região foi avisado');
  perform tst.ok((select count(*) from notifications where user_id = pro2 and type = 'request') = 0, 'outra categoria NÃO foi avisada');
  perform tst.ok((select count(*) from notifications where user_id = cli and type = 'request') = 0, 'autor NÃO é avisado');

  perform tst.as_user(out_);
  perform tst.ok((select count(*) from requests_public where id = v_req) = 1, 'outro usuário vê pedido aberto');
  perform tst.ok(not (select for_me from requests_public where id = v_req), 'não-profissional: for_me falso');
  perform tst.denied(format('insert into request_replies (request_id, worker_id, body) values (%L, %L, %L)', v_req, wp, 'oi eu faço'), 'não-profissional NÃO responde');
  perform tst.ok((select count(*) from requests) = 0, 'tabela requests fechada para outros');

  perform tst.as_user(pro);
  perform tst.ok((select for_me from requests_public where id = v_req), 'pedreiro: pedido é para ele');
  insert into request_replies (request_id, worker_id, body) values (v_req, wp, 'Faço sim, posso ir amanhã');
  perform tst.denied(format('insert into request_replies (request_id, worker_id, body) values (%L, %L, %L)', v_req, wp, 'de novo'), 'resposta duplicada recusada');
  perform tst.ok((select i_replied from requests_public where id = v_req), 'i_replied marca resposta');
  perform tst.as_user(pro2);
  perform tst.denied(format('insert into request_replies (request_id, worker_id, body) values (%L, %L, %L)', v_req, wp, 'me passando por outro'), 'NÃO responde como outro profissional');
  perform tst.as_user(out_);
  perform tst.ok((select count(*) from request_replies_public) = 0, 'terceiros NÃO veem respostas');
  perform tst.as_user(cli);
  perform tst.ok((select count(*) from request_replies_public where request_id = v_req) = 1, 'autor vê a resposta');
  perform tst.as_root();
  perform tst.ok((select count(*) from notifications where user_id = cli and type = 'request_reply') = 1, 'autor foi avisado da resposta');

  perform tst.as_user(out_);
  perform public.close_request(v_req);
  perform tst.as_root();
  perform tst.ok((select status from requests where id = v_req) = 'open', 'outro NÃO encerra pedido alheio');
  perform tst.as_user(cli);
  perform public.close_request(v_req);
  perform tst.as_user(out_);
  perform tst.ok((select count(*) from requests_public where id = v_req) = 0, 'pedido encerrado some para os outros');
  perform tst.as_user(cli);
  perform tst.ok((select count(*) from requests_public where id = v_req) = 1, 'autor ainda vê pedido encerrado');
  perform tst.as_user(pro);
  perform tst.denied(format('insert into request_replies (request_id, worker_id, body) values (%L, %L, %L)', v_req, wp, 'tarde demais'), 'pedido encerrado não recebe resposta');

  -- limite de 3 pedidos por dia
  perform tst.as_user(cli);
  insert into requests (category_id, community, title) values (null, 'Centro', 'Pedido número dois'), (null, 'Centro', 'Pedido número três');
  perform tst.denied($$insert into requests (category_id, community, title) values (null, 'Centro', 'Pedido número quatro')$$, 'limite de 3 pedidos/dia');

  -- ===== status 24h =====
  perform tst.as_user(cli);
  perform tst.denied($$insert into statuses (worker_id, body) values ('70000000-0000-0000-0000-00000000000a', 'sou eu')$$, 'cliente NÃO posta status');
  perform tst.as_user(pro);
  insert into statuses (worker_id, body) values (wp, 'Hoje tem vaga na agenda!') returning id into v_st;
  perform tst.denied($$insert into statuses (worker_id, body, photo) values ('70000000-0000-0000-0000-00000000000a', 'x', 'outra-pessoa/foto.jpg')$$, 'foto de outra pasta recusada');
  perform tst.denied($$insert into statuses (worker_id, body) values ('70000000-0000-0000-0000-00000000000a', '')$$, 'status vazio recusado');
  perform tst.as_anon();
  perform tst.ok((select count(*) from statuses_public) = 1, 'anon vê status ativo');
  perform tst.as_root();
  update statuses set expires_at = now() - interval '1 minute' where id = v_st;
  perform tst.as_anon();
  perform tst.ok((select count(*) from statuses_public) = 0, 'status vencido some');
  perform tst.as_root();
  update statuses set expires_at = now() - interval '2 days' where id = v_st;
  perform public.cleanup_interaction();
  perform tst.ok((select count(*) from statuses) = 0, 'limpeza apaga status vencido');

  -- ===== mural =====
  perform tst.as_user(cli);
  insert into mural_posts (kind, community, body) values ('doacao', 'Centro', 'Doo um sofá em bom estado') returning id into v_mu;
  perform tst.denied($$insert into mural_posts (kind, community, body) values ('golpe', 'Centro', 'tipo inválido aqui')$$, 'tipo de aviso inválido');
  perform tst.as_user(out_);
  insert into mural_comments (post_id, body) values (v_mu, 'Tenho interesse!') returning id into v_cm;
  insert into mural_likes (post_id) values (v_mu);
  perform tst.ok((select likes_count from mural_public where id = v_mu) = 1 and (select comments_count from mural_public where id = v_mu) = 1, 'contadores do mural');
  perform tst.ok((select liked_by_me from mural_public where id = v_mu), 'liked_by_me');
  perform tst.as_root();
  perform tst.ok((select count(*) from notifications where user_id = cli and type = 'comment') = 1, 'autor avisado do comentário');
  perform tst.as_user(pro);
  delete from mural_comments where id = v_cm;
  perform tst.as_root();
  perform tst.ok((select count(*) from mural_comments where id = v_cm) = 1, 'terceiro NÃO apaga comentário');
  perform tst.as_user(cli);
  delete from mural_comments where id = v_cm;
  perform tst.as_root();
  perform tst.ok((select count(*) from mural_comments where id = v_cm) = 0, 'dono do aviso apaga comentário');

  -- ===== denúncia e bloqueio dos novos conteúdos =====
  perform tst.as_user(out_);
  perform public.report_content('mural', v_mu, 'spam', 'teste');
  perform public.report_content('request', v_req, 'golpe');
  perform tst.denied(format('select public.report_content(%L, %L, %L)', 'mural', gen_random_uuid(), 'spam'), 'denúncia de conteúdo inexistente recusada');
  perform tst.as_root();
  perform tst.ok((select count(*) from content_reports where target_type in ('mural','request')) = 2, 'denúncias gravadas');
  perform tst.as_user(out_);
  perform public.block_author('mural', v_mu);
  perform tst.ok((select count(*) from mural_public where id = v_mu) = 0, 'bloqueado: aviso some do mural');
  perform tst.as_user(adm);
  perform tst.ok((select count(*) from content_reports where target_type = 'mural') = 1, 'admin vê as denúncias');
  delete from mural_posts where id = v_mu;
  perform tst.as_root();
  perform tst.ok((select count(*) from mural_posts where id = v_mu) = 0, 'admin apaga aviso');

  -- ===== suspensão =====
  insert into banned_users (user_id) values (cli);
  perform tst.as_user(cli);
  perform tst.denied($$insert into mural_posts (kind, community, body) values ('aviso', 'Centro', 'aviso de banido')$$, 'banido NÃO publica');

  -- ===== conquistas e profissional da semana =====
  perform tst.as_anon();
  j := public.worker_achievements(wp);
  perform tst.ok((j ->> 'perfil_completo')::boolean = false and (j ->> 'prestativo')::boolean = false, 'conquistas começam vazias');
  perform tst.ok(public.worker_achievements(gen_random_uuid()) is null, 'perfil inexistente: nulo');
  perform tst.as_root();
  insert into worker_photos (worker_id, path, sort_order) values (wp, 'x/a.jpg', 1), (wp, 'x/b.jpg', 2), (wp, 'x/c.jpg', 3);
  update workers set photo_path = 'x/avatar.jpg', services = array['Reforma'] where id = wp;
  perform tst.as_anon();
  j := public.worker_achievements(wp);
  perform tst.ok((j ->> 'perfil_completo')::boolean and (j ->> 'galeria')::boolean, 'perfil completo + galeria');
  perform tst.ok((select id from public.worker_of_week()) = wp, 'profissional da semana (resposta ao pedido)');
  perform tst.as_root();
  delete from request_replies;
  delete from statuses;
  perform tst.ok((select count(*) from public.worker_of_week()) = 0, 'sem atividade: ninguém em destaque');
end $t$;
rollback;
\echo interact_tests OK
