-- Testes das enquetes: só o admin cria/encerra/apaga; cada pessoa vota uma vez; resultados públicos.
\set ON_ERROR_STOP on
\set QUIET on
begin;
select tst.as_root();

insert into auth.users (id, email) values
  ('51000000-0000-0000-0000-00000000000b', 'cli@p.local'),
  ('51000000-0000-0000-0000-00000000000c', 'out@p.local'),
  ('51000000-0000-0000-0000-0000000000ad', 'adm@p.local');
insert into public.admins (user_id) values ('51000000-0000-0000-0000-0000000000ad');
insert into public.terms_acceptance (user_id, version) select id, '2026-11' from auth.users where email like '%@p.local';
insert into public.profiles (user_id, display_name) values ('51000000-0000-0000-0000-00000000000b', 'Bia Cliente'), ('51000000-0000-0000-0000-00000000000c', 'Caio Outro');

do $t$
declare
  cli uuid := '51000000-0000-0000-0000-00000000000b'; out_ uuid := '51000000-0000-0000-0000-00000000000c';
  adm uuid := '51000000-0000-0000-0000-0000000000ad';
  v_poll uuid; v_o1 uuid; v_o2 uuid; v_old uuid; n int; j jsonb;
begin
  perform tst.as_user(cli);
  perform tst.ok(admin_create_poll('Qual serviço falta?', array['A','B'], null, null, false) is null, 'cliente NÃO cria enquete (retorno nulo)');
  perform tst.as_root();
  perform tst.ok((select count(*) from polls) = 0, 'nenhuma enquete foi criada pelo cliente');
  perform tst.as_user(cli);
  perform tst.denied($$insert into polls (question) values ('Pergunta direta?')$$, 'cliente NÃO insere em polls');

  perform tst.as_user(adm);
  v_poll := admin_create_poll('Qual serviço falta na região?', array['Eletricista','  Encanador ','','Mecânico'], 'Centro', 7, false);
  perform tst.ok(v_poll is not null, 'admin cria enquete');
  perform tst.ok((select jsonb_array_length(options) from polls_public where id = v_poll) = 3, 'opções vazias são descartadas');
  perform tst.ok((select options -> 1 ->> 'label' from polls_public where id = v_poll) = 'Encanador', 'opção é aparada e mantém a ordem');
  perform tst.denied($$select admin_create_poll('Só uma opção?', array['A'], null, null, false)$$, 'mínimo de 2 opções');
  perform tst.denied($$select admin_create_poll('Muitas opções aqui?', array['1','2','3','4','5','6','7'], null, null, false)$$, 'máximo de 6 opções');
  perform tst.denied($$select admin_create_poll('Prazo inválido?', array['A','B'], null, 0, false)$$, 'prazo inválido recusado');

  -- anônimo vê, mas não vota
  perform tst.as_anon();
  perform tst.ok((select count(*) from polls_public where id = v_poll and is_open) = 1, 'anon vê a enquete aberta');
  perform tst.ok((select my_option from polls_public where id = v_poll) is null, 'anon sem voto');
  perform tst.denied('select * from polls', 'anon NÃO lê polls');
  perform tst.denied('select * from poll_votes', 'anon NÃO lê votos');
  select (options -> 0 ->> 'id')::uuid, (options -> 1 ->> 'id')::uuid into v_o1, v_o2 from polls_public where id = v_poll;
  perform tst.denied(format('insert into poll_votes (poll_id, user_id, option_id) values (%L, gen_random_uuid(), %L)', v_poll, v_o1), 'anon NÃO vota');

  -- votação
  perform tst.as_user(cli);
  insert into poll_votes (poll_id, option_id) values (v_poll, v_o1);
  perform tst.ok((select my_option from polls_public where id = v_poll) = v_o1, 'my_option mostra meu voto');
  perform tst.denied(format('insert into poll_votes (poll_id, option_id) values (%L, %L)', v_poll, v_o2), 'não vota duas vezes');
  perform tst.denied(format('update poll_votes set option_id = %L where poll_id = %L', v_o2, v_poll), 'NÃO troca o voto');
  perform tst.denied(format('delete from poll_votes where poll_id = %L', v_poll), 'NÃO apaga o voto');
  perform tst.as_user(out_);
  perform tst.ok((select my_option from polls_public where id = v_poll) is null, 'outro usuário não herda meu voto');
  perform tst.ok((select count(*) from poll_votes) = 0, 'votos de outros ficam escondidos');
  insert into poll_votes (poll_id, option_id) values (v_poll, v_o1);
  perform tst.as_anon();
  perform tst.ok((select total_votes from polls_public where id = v_poll) = 2, 'total de votos público');
  perform tst.ok((select (options -> 0 ->> 'votes')::int from polls_public where id = v_poll) = 2, 'votos por opção públicos');

  -- opção de outra enquete
  perform tst.as_user(adm);
  v_old := admin_create_poll('Outra enquete qualquer?', array['X','Y'], null, null, false);
  perform tst.as_user(cli);
  perform tst.denied(format('insert into poll_votes (poll_id, option_id) values (%L, %L)', v_old, v_o2), 'opção de outra enquete recusada');

  -- encerrar
  perform tst.as_user(out_);
  execute format('update polls set closed = true where id = %L', v_poll);
  execute format('delete from polls where id = %L', v_poll);
  perform tst.as_root();
  perform tst.ok((select count(*) from polls where id = v_poll and not closed) = 1, 'usuário NÃO encerra nem apaga');
  perform tst.as_user(adm);
  update polls set closed = true, question = 'Tentando mudar a pergunta' where id = v_poll;
  perform tst.ok((select question from polls_public where id = v_poll) = 'Qual serviço falta na região?', 'pergunta não muda depois de criada');
  perform tst.ok(not (select is_open from polls_public where id = v_poll), 'enquete encerrada');
  perform tst.as_user(adm);
  update polls set closed = false where id = v_poll;
  perform tst.ok((select is_open from polls_public where id = v_poll), 'admin reabre');
  -- prazo vencido
  perform tst.as_root();
  update polls set closes_at = now() - interval '1 minute' where id = v_poll;
  perform tst.ok(not (select is_open from polls_public where id = v_poll), 'prazo vencido = encerrada');
  perform tst.as_user(cli);
  perform tst.denied(format('insert into poll_votes (poll_id, option_id) values (%L, %L)', v_poll, v_o1), 'sem voto depois do prazo');

  -- notificar todos
  perform tst.as_user(adm);
  perform admin_create_poll('Enquete com aviso?', array['Sim','Não'], null, null, true);
  perform tst.as_root();
  perform tst.ok((select count(*) from notifications where user_id = cli and type = 'broadcast' and link = '#/enquetes') = 1, 'aviso da enquete chega ao cliente');

  -- apagar leva opções e votos junto
  perform tst.as_user(adm);
  delete from polls where id = v_poll;
  perform tst.as_root();
  perform tst.ok((select count(*) from poll_options where poll_id = v_poll) = 0 and (select count(*) from poll_votes where poll_id = v_poll) = 0, 'apagar remove opções e votos');
end $t$;
rollback;
