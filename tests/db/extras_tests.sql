-- Testes dos extras do admin: profissional da semana, avisos agendados, sugestões, participação.
\set ON_ERROR_STOP on
\set QUIET on
begin;
select tst.as_root();

insert into auth.users (id, email) values
  ('52000000-0000-0000-0000-00000000000b', 'cli@x.local'),
  ('52000000-0000-0000-0000-00000000000c', 'pro@x.local'),
  ('52000000-0000-0000-0000-0000000000ad', 'adm@x.local');
insert into public.admins (user_id) values ('52000000-0000-0000-0000-0000000000ad');
insert into public.terms_acceptance (user_id, version) select id, '2026-11' from auth.users where email like '%@x.local';
insert into public.profiles (user_id, display_name) values ('52000000-0000-0000-0000-00000000000b', 'Bia Cliente');
insert into public.workers (user_id, full_name, profession, community, serves_communities, description, whatsapp, status)
  values ('52000000-0000-0000-0000-00000000000c', 'Carlos Pedreiro', 'Pedreiro', 'Centro', '{Centro}', 'Faço reformas em geral com capricho.', '5593991234567', 'approved');

do $t$
declare
  cli uuid := '52000000-0000-0000-0000-00000000000b'; pro uuid := '52000000-0000-0000-0000-00000000000c';
  adm uuid := '52000000-0000-0000-0000-0000000000ad';
  v_w uuid; v_s uuid; v_id uuid; n int;
begin
  select id into v_w from workers where user_id = pro;

  -- Profissional da semana
  perform tst.as_user(cli);
  perform tst.ok(admin_set_spotlight(v_w, 'Atende rápido e com capricho', 7, false) is null, 'cliente NÃO define profissional da semana');
  perform tst.as_root();
  perform tst.ok((select count(*) from spotlight) = 0, 'nada foi criado pelo cliente');
  perform tst.as_user(cli);
  perform tst.denied($$insert into spotlight (worker_id, blurb, ends_at) values (gen_random_uuid(), 'x x x x x', now())$$, 'cliente NÃO insere direto');
  perform tst.as_user(adm);
  perform tst.ok(admin_set_spotlight(v_w, 'Atende rápido e com capricho', 7, true) is not null, 'admin define profissional da semana');
  perform tst.denied($$select admin_set_spotlight(gen_random_uuid(), 'Texto qualquer aqui', 7, false)$$, 'só profissional aprovado');
  perform tst.denied($$select admin_set_spotlight(( select id from workers limit 1), 'Texto qualquer aqui', 99, false)$$, 'prazo inválido recusado');
  perform tst.as_anon();
  perform tst.ok((select count(*) from spotlight_public where worker_id = v_w) = 1, 'anon vê o profissional da semana');
  perform tst.denied('select * from spotlight', 'anon NÃO lê a tabela');
  perform tst.as_root();
  perform tst.ok((select count(*) from notifications where user_id = cli and link = '#/profissional/' || v_w::text) = 1, 'aviso do profissional da semana chega');
  perform tst.as_user(adm);
  perform admin_set_spotlight(v_w, 'Segunda indicação da semana', 3, false);
  perform tst.as_root();
  perform tst.ok((select count(*) from spotlight_public) = 1, 'só um em destaque por vez');
  perform tst.as_user(adm); perform admin_clear_spotlight();
  perform tst.as_anon();
  perform tst.ok((select count(*) from spotlight_public) = 0, 'encerrar remove da vitrine');
  perform tst.as_root();
  update workers set status = 'pending' where id = v_w;
  perform tst.as_user(adm);
  perform tst.denied(format($q$select admin_set_spotlight(%L, 'Texto qualquer aqui', 7, false)$q$, v_w), 'profissional pendente não vira destaque');
  perform tst.as_root(); update workers set status = 'approved' where id = v_w;

  -- Avisos agendados
  perform tst.as_user(cli);
  perform tst.ok(admin_schedule_broadcast('Aviso do cliente', 'x', '#/', 'todos', now() + interval '1 hour') is null, 'cliente NÃO agenda aviso');
  perform tst.denied($$select * from scheduled_broadcasts$$, 'cliente NÃO lê agendados');
  perform tst.as_user(adm);
  v_id := admin_schedule_broadcast('Bom fim de semana!', 'Passando para desejar', '#/', 'todos', now() + interval '1 hour');
  perform tst.ok(v_id is not null, 'admin agenda aviso');
  perform tst.denied($$select admin_schedule_broadcast('Passado', 'x', '#/', 'todos', now() - interval '1 day')$$, 'horário passado recusado');
  perform tst.denied($$select admin_schedule_broadcast('Link ruim', 'x', 'http://x.com', 'todos', now() + interval '1 hour')$$, 'link externo recusado');
  perform tst.ok((select count(*) from admin_list_scheduled()) = 1, 'admin lista agendados');
  perform tst.as_root();
  perform run_scheduled_broadcasts();
  perform tst.ok((select sent_at from scheduled_broadcasts where id = v_id) is null, 'antes da hora não envia');
  update scheduled_broadcasts set send_at = now() - interval '1 minute' where id = v_id;
  n := run_scheduled_broadcasts();
  perform tst.ok(n >= 2, 'na hora, envia');
  perform tst.ok((select count(*) from notifications where user_id = cli and title = 'Bom fim de semana!') = 1, 'cliente recebe o aviso agendado');
  perform tst.ok((select sent_at is not null and sent_count >= 2 from scheduled_broadcasts where id = v_id), 'marca como enviado');
  perform run_scheduled_broadcasts();
  perform tst.ok((select count(*) from notifications where user_id = cli and title = 'Bom fim de semana!') = 1, 'não envia duas vezes');
  perform tst.as_user(adm);
  v_id := admin_schedule_broadcast('Vai cancelar', null, null, 'clientes', now() + interval '2 days');
  perform admin_cancel_scheduled(v_id);
  perform tst.as_root();
  perform tst.ok((select count(*) from scheduled_broadcasts where title = 'Vai cancelar') = 0, 'cancelar remove');

  perform tst.as_user(cli);
  perform tst.denied($$select run_scheduled_broadcasts()$$, 'cliente NÃO roda o disparo');

  -- Sugestões
  perform tst.as_anon();
  perform tst.denied($$select send_suggestion('ideia', 'Quero mais categorias')$$, 'anon NÃO envia sugestão');
  perform tst.as_user(cli);
  perform tst.ok(send_suggestion('ideia', '  Quero ver mais categorias  ') is not null, 'cliente envia sugestão');
  perform tst.denied($$select send_suggestion('ideia', 'abc')$$, 'texto muito curto recusado');
  perform tst.denied($$select * from suggestions$$, 'cliente NÃO lê a tabela');
  perform tst.denied($$insert into suggestions (body) values ('direto na tabela')$$, 'cliente NÃO insere direto');
  perform send_suggestion('problema', 'O app travou ontem'); perform send_suggestion('elogio', 'Muito bom o app');
  perform send_suggestion('ideia', 'Mais uma sugestão boa'); perform send_suggestion('ideia', 'E outra sugestão aqui');
  perform tst.denied($$select send_suggestion('ideia', 'Sexta sugestão do dia')$$, 'limite de 5 por dia');
  perform tst.ok((select count(*) from admin_list_suggestions()) = 0, 'cliente NÃO lista sugestões');
  perform tst.as_user(adm);
  perform tst.ok((select count(*) from admin_list_suggestions()) = 5, 'admin lista sugestões');
  perform tst.ok((select author from admin_list_suggestions() limit 1) = 'Bia Cliente', 'mostra o nome de quem enviou');
  select id into v_id from admin_list_suggestions() limit 1;
  perform admin_set_suggestion(v_id, 'done');
  perform tst.ok((select count(*) from admin_list_suggestions('done')) = 1, 'admin marca como feita');
  perform tst.denied($$select admin_set_suggestion(gen_random_uuid(), 'xyz')$$, 'status inválido recusado');

  -- Participação
  perform tst.as_user(cli);
  perform tst.ok(admin_engagement() is null, 'cliente NÃO vê participação');
  perform tst.as_user(adm);
  perform tst.ok((admin_engagement() ->> 'suggestions_new')::int = 4, 'participação conta sugestões novas');
  perform tst.ok((admin_engagement() ->> 'signups_7d')::int = 3, 'participação conta cadastros da semana');

  -- Novidades do administrador: todos seguem; só quem sai deixa de receber
  perform tst.as_user(cli);
  perform tst.ok(admin_post_news('Novidade do cliente', 'x', null) is null, 'cliente NÃO posta novidade');
  perform tst.denied($$insert into admin_news (title) values ('Direto na tabela')$$, 'cliente NÃO insere direto');
  perform tst.ok(my_news_follow(), 'todo mundo já começa seguindo');
  perform tst.as_user(adm);
  perform tst.denied($$select admin_post_news('ab', 'x', null)$$, 'título curto recusado');
  perform tst.denied($$select admin_post_news('Link ruim aqui', 'x', 'http://x.com')$$, 'link externo recusado');
  n := admin_post_news('Chegou o Mural!', 'Agora tem vagas e doações.', '#/mural');
  perform tst.ok(n >= 2, 'admin posta e o aviso sai para os seguidores');
  perform tst.as_root();
  perform tst.ok((select count(*) from notifications where user_id = cli and type = 'news' and link = '#/novidades') = 1, 'cliente recebe o aviso da novidade');
  perform tst.ok((select count(*) from notifications where user_id = pro and type = 'news') = 1, 'profissional recebe o aviso da novidade');
  perform tst.as_anon();
  perform tst.ok((select count(*) from admin_news_public) = 1, 'anon lê as novidades');
  perform tst.denied('select * from admin_news', 'anon NÃO lê a tabela');
  perform tst.denied($$select set_news_follow(false)$$, 'anon NÃO mexe no seguir');
  perform tst.as_user(cli);
  perform tst.ok(set_news_follow(false) = false, 'cliente deixa de seguir');
  perform tst.ok(not my_news_follow(), 'estado de seguir reflete');
  perform tst.as_user(adm);
  perform admin_post_news('Segunda novidade', '', null);
  perform tst.as_root();
  perform tst.ok((select count(*) from notifications where user_id = cli and type = 'news') = 1, 'quem saiu NÃO recebe a segunda');
  perform tst.ok((select count(*) from notifications where user_id = pro and type = 'news') = 2, 'quem segue recebe a segunda');
  perform tst.as_user(cli); perform set_news_follow(true);
  perform tst.ok(my_news_follow(), 'volta a seguir');
  perform tst.as_user(adm);
  perform admin_delete_news((select id from admin_news_public order by created_at limit 1));
  perform tst.as_root();
  perform tst.ok((select count(*) from admin_news) = 1, 'admin apaga novidade');
  perform tst.as_user(cli); perform admin_delete_news((select id from admin_news_public limit 1));
  perform tst.as_root();
  perform tst.ok((select count(*) from admin_news) = 1, 'cliente NÃO apaga novidade');
end $t$;
rollback;
