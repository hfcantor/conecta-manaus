-- Testes da v2: avaliações, feed, seguir, chat, notificações e VIP.
\set ON_ERROR_STOP on
\set QUIET on
begin;
select tst.as_root();

insert into auth.users (id, email) values
  ('10000000-0000-0000-0000-00000000000a', 'ana@t.local'),     -- profissional
  ('10000000-0000-0000-0000-00000000000b', 'bia@t.local'),     -- cliente
  ('10000000-0000-0000-0000-00000000000c', 'caio@t.local'),    -- outro cliente
  ('10000000-0000-0000-0000-00000000000d', 'duda@t.local');    -- profissional 2
insert into public.workers (id, user_id, full_name, profession, community, serves_communities, description, whatsapp, status)
values ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'Ana Pedreira', 'Pedreiro', 'Centro', '{Centro}', 'Faço reformas em geral com capricho', '5593991234567', 'approved'),
       ('20000000-0000-0000-0000-00000000000d', '10000000-0000-0000-0000-00000000000d', 'Duda Pintora', 'Pintor', 'Japiim', '{Japiim}', 'Pinturas internas e externas bem feitas', '5593991234568', 'approved');
-- todos aceitaram os Termos (o teste de "sem aceite" fica na seção 12)
insert into public.terms_acceptance (user_id, version)
select id, '2026-11' from auth.users where email like '%@t.local';

do $t$
declare
  ana uuid := '10000000-0000-0000-0000-00000000000a'; bia uuid := '10000000-0000-0000-0000-00000000000b';
  caio uuid := '10000000-0000-0000-0000-00000000000c'; duda uuid := '10000000-0000-0000-0000-00000000000d';
  wa uuid := '20000000-0000-0000-0000-00000000000a'; wd uuid := '20000000-0000-0000-0000-00000000000d';
  v_post uuid; v_conv uuid; v_pay uuid; r jsonb; n int;
begin
  -- ===== anônimo =====
  perform tst.as_anon();
  perform tst.ok((select count(*) from reviews_public) = 0, 'anon lê reviews_public');
  perform tst.ok((select count(*) from posts_public) = 0, 'anon lê posts_public');
  perform tst.ok((select count(*) from vip_plans) = 2, 'anon vê os 2 planos VIP');
  perform tst.denied('select * from reviews', 'anon NÃO lê tabela reviews');
  perform tst.denied('select * from messages', 'anon NÃO lê mensagens');
  perform tst.denied('select * from notifications', 'anon NÃO lê notificações');
  perform tst.denied($$insert into reviews (worker_id, rating) values ('20000000-0000-0000-0000-00000000000a', 5)$$, 'anon NÃO avalia');
  perform tst.denied('select public.start_conversation(''20000000-0000-0000-0000-00000000000a'')', 'anon NÃO abre conversa');

  -- ===== avaliações =====
  perform tst.as_user(bia);
  perform tst.denied($$insert into reviews (worker_id, rating) values ('20000000-0000-0000-0000-00000000000a', 5)$$, 'cliente sem nome NÃO avalia');
  insert into profiles (user_id, display_name) values (bia, 'Bia Cliente');
  perform tst.denied($$insert into profiles (user_id, display_name) values ('10000000-0000-0000-0000-00000000000c', 'Falso')$$, 'NÃO cria perfil de outra pessoa');
  insert into reviews (worker_id, rating, comment) values (wa, 5, 'Excelente trabalho');
  perform tst.denied($$insert into reviews (worker_id, rating) values ('20000000-0000-0000-0000-00000000000a', 1)$$, 'só 1 avaliação por pessoa');
  perform tst.denied($$insert into reviews (worker_id, rating) values ('20000000-0000-0000-0000-00000000000a', 9)$$, 'nota fora de 1..5 bloqueada');
  update reviews set reply = 'resposta falsa' where worker_id = wa;
  perform tst.ok((select reply from reviews where worker_id = wa) is null, 'autor NÃO escreve a resposta do profissional');
  perform tst.as_user(ana);
  perform tst.denied($$insert into reviews (worker_id, rating) values ('20000000-0000-0000-0000-00000000000a', 5)$$, 'profissional NÃO avalia a si mesmo');
  perform tst.ok((select count(*) from notifications where type = 'review') = 1, 'profissional recebe notificação da avaliação');
  update reviews set reply = 'Obrigada!', rating = 1 where worker_id = wa;
  perform tst.ok((select rating from reviews where worker_id = wa) = 5 and (select reply from reviews where worker_id = wa) = 'Obrigada!', 'profissional responde mas NÃO muda a nota');
  perform tst.as_user(caio);
  perform tst.zero_rows($$update reviews set comment = 'hack' where worker_id = '20000000-0000-0000-0000-00000000000a'$$, 'terceiro NÃO edita avaliação');
  perform tst.zero_rows($$delete from reviews where worker_id = '20000000-0000-0000-0000-00000000000a'$$, 'terceiro NÃO apaga avaliação');
  perform tst.as_anon();
  perform tst.ok((select rating_avg from workers_public where id = wa) = 5.0 and (select rating_count from workers_public where id = wa) = 1, 'média e total de avaliações na view pública');
  perform tst.ok((select author_name from reviews_public where worker_id = wa) = 'Bia Cliente', 'nome do autor aparece na avaliação');
  perform tst.as_user(bia);
  perform tst.ok((select count(*) from notifications where type = 'review_reply') = 1, 'cliente é avisada da resposta');

  -- ===== feed =====
  perform tst.as_user(bia);
  perform tst.denied($$insert into posts (worker_id, body) values ('20000000-0000-0000-0000-00000000000a', 'oi')$$, 'cliente NÃO publica em nome do profissional');
  perform tst.as_user(caio);
  insert into profiles (user_id, display_name) values (caio, 'Caio');
  insert into follows (worker_id) values (wa);
  perform tst.denied($$insert into follows (worker_id, follower_id) values ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b')$$, 'NÃO segue em nome de outro');
  perform tst.as_user(ana);
  perform tst.denied($$insert into follows (worker_id) values ('20000000-0000-0000-0000-00000000000a')$$, 'profissional NÃO segue a si mesmo');
  perform tst.ok((select count(*) from notifications where type = 'follow') = 1, 'profissional avisado do novo seguidor');
  perform tst.denied($$insert into posts (worker_id, body, photos) values ('20000000-0000-0000-0000-00000000000a', 'x', '{10000000-0000-0000-0000-00000000000b/a.jpg}')$$, 'NÃO usa foto da pasta de outra pessoa');
  perform tst.denied($$insert into posts (worker_id, body) values ('20000000-0000-0000-0000-00000000000d', 'x')$$, 'NÃO publica no perfil de outro profissional');
  insert into posts (worker_id, body, photos) values (wa, 'Obra nova finalizada', array[ana::text || '/p1.jpg']) returning id into v_post;
  perform tst.as_user(caio);
  perform tst.ok((select count(*) from notifications where type = 'post') = 1, 'seguidor avisado da nova publicação');
  perform tst.ok((select following_author from posts_public where id = v_post), 'posts_public sabe que eu sigo o autor');
  insert into post_likes (post_id) values (v_post);
  insert into post_comments (post_id, body) values (v_post, 'Ficou top!');
  perform tst.ok((select likes_count from posts_public where id = v_post) = 1 and (select liked_by_me from posts_public where id = v_post), 'curtida contada');
  perform tst.ok((select comments_count from posts_public where id = v_post) = 1, 'comentário contado');
  perform tst.as_user(bia);
  perform tst.zero_rows('delete from post_comments', 'terceiro NÃO apaga comentário alheio');
  perform tst.zero_rows('delete from posts', 'terceiro NÃO apaga publicação alheia');
  perform tst.as_user(ana);
  perform tst.ok((select count(*) from notifications where type in ('like','comment')) = 2, 'autor avisado de curtida e comentário');
  perform tst.ok((select can_delete from post_comments_public where post_id = v_post), 'dono da publicação pode apagar comentário');
  delete from post_comments where post_id = v_post;
  perform tst.ok((select comments_count from posts_public where id = v_post) = 0, 'dono da publicação apagou o comentário');

  -- ===== chat =====
  perform tst.as_user(bia);
  v_conv := public.start_conversation(wa);
  perform tst.ok(v_conv = public.start_conversation(wa), 'mesma conversa é reaproveitada');
  insert into messages (conversation_id, body) values (v_conv, 'Olá, faz orçamento?');
  insert into messages (conversation_id, body) values (v_conv, 'Para sábado');
  perform tst.as_user(caio);
  perform tst.ok((select count(*) from messages) = 0, 'terceiro NÃO lê mensagens dos outros');
  perform tst.ok((select count(*) from conversations) = 0, 'terceiro NÃO vê conversa dos outros');
  perform tst.denied(format('insert into messages (conversation_id, body) values (%L, %L)', v_conv, 'intruso'), 'terceiro NÃO manda mensagem na conversa');
  perform tst.ok((select count(*) from public.my_conversations()) = 0, 'my_conversations de terceiro vazio');
  perform tst.as_user(ana);
  perform tst.ok((select count(*) from messages where conversation_id = v_conv) = 2, 'profissional lê a conversa');
  perform tst.ok((select count(*) from notifications where type = 'message') = 1, 'só 1 aviso por conversa não lida (sem spam)');
  perform tst.ok((select unread from public.my_conversations() where id = v_conv) = 2 and (select i_am_worker from public.my_conversations() where id = v_conv), 'conversas mostram 2 não lidas');
  perform tst.ok((public.my_badges()->>'messages')::int = 2, 'contador de mensagens no cabeçalho');
  perform public.mark_conversation_read(v_conv);
  perform tst.ok((public.my_badges()->>'messages')::int = 0, 'marcar como lida zera o contador');
  perform tst.ok((select whatsapp from public.conversation_info(v_conv)) is null, 'profissional não recebe telefone do cliente');
  perform tst.as_user(bia);
  perform tst.ok((select other_name from public.conversation_info(v_conv)) = 'Ana Pedreira', 'cliente vê o nome do profissional na conversa');
  perform tst.ok((select count(*) from notifications where user_id <> bia) = 0, 'cada um só vê suas notificações');
  perform public.mark_notifications_read();
  perform tst.ok((public.my_badges()->>'notifications')::int = 0, 'marcar notificações como lidas');

  -- ===== web push =====
  perform public.save_push_subscription('https://push.example/abc', 'k', 'a');
  perform tst.denied('select * from web_push_subscriptions', 'tabela de push NÃO é lida pela API');
  perform tst.as_user(caio);
  perform public.save_push_subscription('https://push.example/abc', 'k2', 'a2');
  perform tst.as_root();
  perform tst.ok((select user_id from web_push_subscriptions where endpoint = 'https://push.example/abc') = caio, 'aparelho passa para quem entrou por último');

  -- ===== VIP =====
  perform tst.as_user(ana);
  update workers set vip_until = now() + interval '1 year' where id = wa;
  perform tst.ok((select vip_until from workers where id = wa) is null, 'profissional NÃO se dá VIP');
  perform tst.denied($$select public.vip_mark_paid(gen_random_uuid(), 'x', 100)$$, 'usuário NÃO chama vip_mark_paid');
  perform tst.denied($$insert into vip_payments (worker_id, plan, amount, days) values ('20000000-0000-0000-0000-00000000000a', 'mensal', 0.01, 3650)$$, 'usuário NÃO cria pagamento');
  perform tst.as_root();
  insert into vip_payments (worker_id, user_id, plan, amount, days) values (wd, duda, 'mensal', 14.90, 30) returning id into v_pay;
  r := public.vip_mark_paid(v_pay, 'mp-1', 1.00);
  perform tst.ok((r->>'ok')::boolean = false, 'valor menor que o plano NÃO ativa VIP');
  r := public.vip_mark_paid(v_pay, 'mp-1', 14.90);
  perform tst.ok((r->>'ok')::boolean and (select vip_until from workers where id = wd) > now() + interval '29 days', 'pagamento aprovado ativa 30 dias de VIP');
  r := public.vip_mark_paid(v_pay, 'mp-1', 14.90);
  perform tst.ok((r->>'already')::boolean and (select vip_until from workers where id = wd) < now() + interval '31 days', 'aviso repetido do Mercado Pago NÃO soma dias de novo');
  perform tst.as_user(duda);
  perform tst.ok((select count(*) from notifications where type = 'vip') = 1, 'profissional avisado do VIP ativo');
  perform tst.ok((select count(*) from vip_payments) = 1, 'profissional vê seus pagamentos');
  perform tst.denied(format('select public.vip_mark_refunded(%L, %L, %L)', v_pay, 'mp-1', 'refunded'), 'usuário NÃO mexe em estorno');
  perform tst.as_root();
  r := public.vip_mark_refunded(v_pay, 'mp-1', 'charged_back');
  perform tst.ok((r->>'revoked')::boolean and coalesce((select vip_until from workers where id = wd), now()) <= now() + interval '1 minute', 'estorno/contestação retira o VIP');
  update public.workers set vip_until = now() + interval '30 days' where id = wd;   -- volta para os próximos testes
  perform tst.as_user(duda);
  perform tst.as_anon();
  perform tst.ok((select id from public.search_workers() limit 1) = wd, 'VIP aparece primeiro na busca');
  perform tst.ok((select count(*) from public.search_workers(p_featured => true)) = 1, 'VIP aparece em destaques');
  perform tst.ok((select vip from workers_public where id = wd), 'selo VIP na view pública');

  -- ===== exclusão de conta limpa tudo =====
  perform tst.as_user(bia);
  perform public.delete_my_account();
  perform tst.as_root();
  perform tst.ok((select count(*) from reviews where author_id = bia) = 0 and (select count(*) from conversations where client_id = bia) = 0, 'excluir conta apaga avaliações e conversas');
  perform tst.as_root();
end $t$;

-- ===== 12. Termos, denúncia, bloqueio e suspensão =====
do $t$
declare
  ana uuid := '10000000-0000-0000-0000-00000000000a'; caio uuid := '10000000-0000-0000-0000-00000000000c';
  eva uuid := '10000000-0000-0000-0000-00000000000e'; adm uuid := '10000000-0000-0000-0000-0000000000ad';
  wa uuid := '20000000-0000-0000-0000-00000000000a'; v_post uuid; v_conv uuid; v_rep uuid; v_wa jsonb;
begin
  perform tst.as_root();
  insert into auth.users (id, email) values (eva, 'eva@x.local'), (adm, 'adm@x.local');
  insert into public.admins (user_id) values (adm);
  insert into public.profiles (user_id, display_name) values (eva, 'Eva');
  select id into v_post from public.posts where worker_id = wa limit 1;
  if v_post is null then insert into public.posts (worker_id, author_id, body) values (wa, ana, 'Post de teste') returning id into v_post; end if;

  perform tst.as_user(eva);
  perform tst.denied(format('insert into post_comments (post_id, body) values (%L, %L)', v_post, 'oi'), 'sem aceitar os Termos NÃO comenta');
  perform tst.denied('select public.start_conversation(''20000000-0000-0000-0000-00000000000a'')', 'sem aceitar os Termos NÃO abre conversa');
  insert into terms_acceptance (user_id, version) values (eva, '2026-11');
  perform tst.denied($$insert into terms_acceptance (user_id, version) values ('10000000-0000-0000-0000-00000000000c', 'x')$$, 'NÃO aceita Termos em nome de outro');
  insert into post_comments (post_id, body) values (v_post, 'comentário ofensivo');
  v_conv := public.start_conversation(wa);
  insert into messages (conversation_id, body) values (v_conv, 'mensagem chata');

  -- denúncia
  perform tst.as_user(ana);
  perform public.report_content('conversation', v_conv, 'ofensivo', 'me xingou');
  perform tst.denied(format('select public.report_content(%L, %L, %L)', 'post', v_post, 'spam'), 'NÃO denuncia o próprio conteúdo');
  perform tst.ok((select count(*) from content_reports) = 0, 'usuário comum NÃO lê denúncias');
  perform tst.as_user(caio);
  perform tst.denied(format('select public.report_content(%L, %L, %L)', 'conversation', v_conv, 'spam'), 'NÃO denuncia conversa da qual não participa');
  perform tst.as_user(adm);
  perform tst.ok((select count(*) from notifications where type = 'report') = 1, 'admin é avisado da denúncia');
  select id into v_rep from public.admin_content_reports('open') limit 1;
  perform tst.ok((select snapshot from public.admin_content_reports('open') limit 1) like '%mensagem chata%', 'denúncia guarda o trecho das mensagens');
  perform tst.ok((select author_name from public.admin_content_reports('open') limit 1) = 'Eva', 'admin vê quem foi denunciado');

  -- bloqueio
  perform tst.as_user(ana);
  perform public.block_author('conversation', v_conv);
  perform tst.ok((select count(*) from public.my_blocks()) = 1, 'bloqueio aparece na lista');
  perform tst.ok((select count(*) from post_comments_public where post_id = v_post and body = 'comentário ofensivo') = 0, 'quem bloqueou não vê mais os comentários da pessoa');
  perform tst.as_user(eva);
  perform tst.denied(format('insert into messages (conversation_id, body) values (%L, %L)', v_conv, 'de novo'), 'bloqueada NÃO manda mais mensagem');
  perform tst.denied(format('insert into post_comments (post_id, body) values (%L, %L)', v_post, 'oi'), 'bloqueada NÃO comenta nos posts de quem bloqueou');
  perform tst.denied('insert into follows (worker_id) values (''20000000-0000-0000-0000-00000000000a'')', 'bloqueada NÃO segue quem bloqueou');
  perform tst.denied(format('insert into user_blocks (blocker_id, blocked_id) values (%L, %L)', eva, ana), 'bloqueio só pela função');
  perform tst.as_user(ana);
  perform public.unblock(eva);
  perform tst.ok((select count(*) from public.my_blocks()) = 0, 'desbloquear funciona');

  -- suspensão pelo admin
  perform tst.as_user(caio);
  perform public.admin_ban_from_report(v_rep, true);
  perform tst.as_root();
  perform tst.ok((select count(*) from banned_users) = 0, 'usuário comum NÃO suspende ninguém');
  perform tst.as_user(caio);
  perform tst.as_user(adm);
  perform public.admin_ban_from_report(v_rep, true, 'ofensas');
  perform tst.ok((select author_banned from public.admin_content_reports(null) where id = v_rep), 'autor suspenso');
  perform tst.as_user(eva);
  perform tst.denied(format('insert into post_comments (post_id, body) values (%L, %L)', v_post, 'voltei'), 'suspensa NÃO comenta');
  perform tst.ok((public.my_standing()->>'banned')::boolean, 'app sabe que a conta está suspensa');
  perform tst.as_anon();
  perform tst.ok((select count(*) from post_comments_public where body = 'comentário ofensivo') = 0, 'conteúdo de suspensos some para todos');
  perform tst.as_user(adm);
  perform public.admin_ban_from_report(v_rep, false);
  perform tst.as_user(eva);
  perform tst.ok(not (public.my_standing()->>'banned')::boolean, 'admin reativa a conta');

  -- linha do tempo: visualizações e destaque VIP
  perform tst.as_anon();
  perform public.view_posts(array[v_post]);
  perform public.view_posts(array[v_post]);
  perform tst.ok((select views_count from posts_public where id = v_post) = 2, 'visualizações contadas (visitante também conta)');
  perform tst.as_user(ana);
  perform tst.denied(format('update posts set views = 999 where id = %L', v_post), 'NÃO dá para inventar visualizações');
  perform tst.as_root();
  update public.workers set vip_until = now() + interval '30 days' where id = wa;
  perform tst.as_anon();
  perform tst.ok((select vip_boost from posts_public where id = v_post), 'publicação recente de VIP fica em destaque');
  perform tst.ok((select count(*) from public.feed_random('abc', 15, 0)) = (select count(*) from posts_public), 'ordem aleatória traz todas as publicações');
  perform tst.ok((select array_agg(id) from public.feed_random('abc', 15, 0)) = (select array_agg(id) from public.feed_random('abc', 15, 0)), 'mesma semente = mesma ordem (rolagem sem repetir)');
  perform tst.ok((select id from public.feed_random('xyz', 1, 0)) = v_post, 'VIP fica no topo também na ordem aleatória');

  -- app administrativo
  perform tst.as_user(caio);
  perform tst.ok(public.admin_broadcast('Oi', 'teste') = 0, 'usuário comum NÃO manda aviso geral');
  perform tst.ok(public.admin_overview() is null, 'usuário comum NÃO vê o resumo do admin');
  perform tst.ok(public.admin_security_log() is null, 'usuário comum NÃO vê os registros de segurança');
  perform tst.denied('select * from audit_log', 'registro de auditoria fechado para a API');
  perform tst.denied('select * from security_events', 'eventos de segurança fechados para a API');
  perform tst.as_user(adm);
  perform tst.ok(public.admin_broadcast('Novidade!', 'Agora tem feed', '#/feed', 'todos') >= 4, 'admin manda aviso geral para todos');
  perform tst.denied($$select public.admin_broadcast('Oi', 'x', 'https://golpe.com')$$, 'aviso geral só aceita links do próprio app');
  perform tst.ok((public.admin_overview()->>'users')::int >= 5, 'resumo do admin');
  perform tst.ok((select count(*) from public.admin_vip_workers()) >= 1, 'lista de VIPs ativos');
  perform tst.ok((public.admin_security_log()->>'events_24h')::int >= 3, 'admin vê as tentativas suspeitas');
  perform tst.ok(exists (select 1 from jsonb_array_elements(public.admin_security_log()->'audit') x where x->>'action' like 'update_vip_plans' or x->>'action' like 'insert_banned_users'), 'admin vê o registro de ações administrativas');
  -- verificação em 2 etapas
  perform tst.denied('select public.admin_require_mfa()', 'só liga 2 etapas depois de entrar com o código');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.admin_require_mfa();
  perform tst.as_user(adm);   -- sessão sem código (aal1)
  perform tst.ok(not public.is_admin(), 'com 2 etapas ligadas, senha sozinha NÃO dá acesso de admin');
  perform tst.ok(public.admin_overview() is null, 'sem o código, funções de admin negadas');
  perform tst.ok((public.admin_security_status()->>'mfa_required')::boolean and not (public.admin_security_status()->>'ok')::boolean, 'app sabe que precisa pedir o código');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform tst.ok(public.is_admin() and public.admin_overview() is not null, 'com o código (aal2), acesso de admin liberado');
  perform tst.as_root();
  update public.admins set mfa_required = false where user_id = adm;
  -- 2 etapas pelo WhatsApp
  perform tst.as_user(caio);
  perform tst.denied($$select public.wa_otp_issue(auth.uid(), 's1', 'aal1', '93991234567')$$, 'usuário NÃO gera código de WhatsApp (só o servidor)');
  perform tst.denied('select * from admin_wa_codes', 'códigos do WhatsApp fechados para a API');
  perform tst.denied('select * from admin_wa_sessions', 'sessões verificadas fechadas para a API');
  perform tst.ok(not (public.admin_wa_verify('123456')->>'ok')::boolean, 'usuário comum NÃO verifica código de admin');
  perform tst.as_root();
  perform tst.ok(public.wa_otp_issue(caio, 's1', 'aal1', '93991234567') ? 'error', 'servidor NÃO manda código para quem não é admin');
  perform tst.ok(public.wa_otp_issue(adm, 's1', 'aal1', '123') ? 'error', 'número inválido recusado');
  v_wa := public.wa_otp_issue(adm, 's1', 'aal1', '(93) 99123-4567');
  perform tst.ok(v_wa->>'phone' = '5593991234567' and length(v_wa->>'code') = 6, 'código de 6 números gerado para o número com DDI 55');
  perform tst.ok((select code_hash from admin_wa_codes where user_id = adm) <> v_wa->>'code', 'código guardado só como hash');
  perform tst.ok(public.wa_otp_issue(adm, 's1', 'aal1') ? 'error', 'precisa esperar 1 minuto para outro código');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 's2')::text, true);
  perform tst.ok(not (public.admin_wa_verify(v_wa->>'code')->>'ok')::boolean, 'código não vale em outra sessão de login');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 's1')::text, true);
  perform tst.ok(not (public.admin_wa_verify('000000')->>'ok')::boolean or v_wa->>'code' = '000000', 'código errado recusado');
  perform tst.ok((public.admin_wa_verify(v_wa->>'code')->>'enabled')::boolean, 'código certo liga as 2 etapas pelo WhatsApp');
  perform tst.ok(public.is_admin(), 'sessão verificada pelo WhatsApp tem acesso de admin');
  perform tst.ok(public.admin_security_status()->>'method' = 'whatsapp' and public.admin_security_status()->>'whatsapp' like '%4567', 'app mostra o método e o número mascarado');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 's3')::text, true);
  perform tst.ok(not public.is_admin() and public.admin_overview() is null, 'novo login sem o código do WhatsApp NÃO é admin');
  perform tst.as_root();
  perform tst.ok(public.wa_otp_issue(adm, 's3', 'aal1', '93999998888') ? 'error', 'sem verificar, NÃO troca o número do WhatsApp');
  update public.admin_wa_codes set sent_at = now() - interval '2 minutes' where user_id = adm;
  v_wa := public.wa_otp_issue(adm, 's3', 'aal1');
  perform tst.ok(v_wa->>'phone' = '5593991234567', 'código vai para o número cadastrado');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 's3')::text, true);
  for i in 1..5 loop perform public.admin_wa_verify(case when v_wa->>'code' = '111111' then '222222' else '111111' end); end loop;
  perform tst.ok(not (public.admin_wa_verify(v_wa->>'code')->>'ok')::boolean, 'depois de 5 erros o código é cancelado');
  perform tst.as_root();
  perform tst.ok(exists (select 1 from security_events where kind = 'codigo_2etapas_errado'), 'erros seguidos ficam registrados como suspeitos');
  update public.admins set mfa_required = false, mfa_method = 'totp', whatsapp = null where user_id = adm;
  -- 2 etapas por e-mail
  perform tst.as_user(caio);
  perform tst.denied($$select public.email_otp_issue(auth.uid(), 's1')$$, 'usuário NÃO gera código de e-mail (só o servidor)');
  perform tst.as_root();
  delete from public.admin_wa_codes;
  perform tst.ok(public.email_otp_issue(caio, 'e1') ? 'error', 'servidor NÃO manda código por e-mail para quem não é admin');
  v_wa := public.email_otp_issue(adm, 'e1');
  perform tst.ok(v_wa->>'email' = (select email from auth.users where id = adm) and length(v_wa->>'code') = 6, 'código vai para o e-mail da conta do admin');
  perform tst.ok(public.email_otp_issue(adm, 'e1') ? 'error', 'e-mail: precisa esperar 1 minuto para outro código');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 'e1')::text, true);
  perform tst.ok((public.admin_wa_verify(v_wa->>'code')->>'enabled')::boolean, 'código do e-mail liga as 2 etapas');
  perform tst.ok(public.admin_security_status()->>'method' = 'email' and public.is_admin(), 'método e-mail ativo e sessão liberada');
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated', 'aal', 'aal1', 'session_id', 'e2')::text, true);
  perform tst.ok(not public.is_admin(), 'novo login sem o código do e-mail NÃO é admin');
  perform tst.as_root();
  update public.admins set mfa_required = false, mfa_method = 'totp' where user_id = adm;
  -- backup
  perform tst.ok((select count(*) from jsonb_object_keys(public.backup_snapshot())) >= 25, 'backup inclui todas as tabelas');
  perform tst.as_user(caio);
  perform tst.denied('select public.backup_snapshot()', 'usuário NÃO gera backup');
  perform tst.ok(not public.admin_backup_check(), 'usuário comum não passa na checagem de backup');
  perform tst.as_root();
  perform tst.as_root();
  insert into public.workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
  values (caio, 'Caio Mecânico', 'Mecânico', 'Centro', '{Centro}', 'Conserto carros e motos com garantia', '5593991234569');
  perform tst.ok((select count(*) from notifications where user_id = adm and type = 'pending') = 1, 'admin é avisado de cadastro novo para aprovar');
  perform tst.as_root();
end $t$;

rollback;
\echo
\echo '*** TESTES DA REDE SOCIAL PASSARAM ***'
