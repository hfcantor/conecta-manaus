-- Testes das indicações: código, convite, aprovação conta, 5 = 7 dias de VIP, limite do mês.
\set ON_ERROR_STOP on
\set QUIET on
begin;
select tst.as_root();

insert into auth.users (id, email) values
  ('30000000-0000-0000-0000-0000000000a0', 'adm@r.local'),
  ('30000000-0000-0000-0000-0000000000b0', 'rafa@r.local');   -- quem indica (profissional)
insert into auth.users (id, email, created_at) values
  ('30000000-0000-0000-0000-0000000000c0', 'velho@r.local', now() - interval '10 days');
insert into auth.users (id, email)
select ('30000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'conv' || i || '@r.local' from generate_series(1, 30) i;
insert into public.admins (user_id) values ('30000000-0000-0000-0000-0000000000a0');
insert into public.workers (id, user_id, full_name, profession, community, serves_communities, description, whatsapp, status)
values ('40000000-0000-0000-0000-0000000000b0', '30000000-0000-0000-0000-0000000000b0', 'Rafa Eletricista', 'Eletricista',
        (public.community_list())[1], array[(public.community_list())[1]], 'Instalações elétricas residenciais', '5592991230000', 'approved');

do $t$
declare
  rafa uuid := '30000000-0000-0000-0000-0000000000b0'; adm uuid := '30000000-0000-0000-0000-0000000000a0';
  velho uuid := '30000000-0000-0000-0000-0000000000c0';
  v_code text; v_code2 text; r jsonb; i int; u uuid; v_until timestamptz; v_until2 timestamptz;
begin
  -- anônimo não vê nada
  perform tst.as_anon();
  perform tst.denied('select public.my_referrals()', 'anon NÃO abre indicações');
  perform tst.denied('select * from referrals', 'anon NÃO lê referrals');

  -- código próprio, estável
  perform tst.as_user(rafa);
  v_code := (public.my_referrals()) ->> 'code';
  v_code2 := (public.my_referrals()) ->> 'code';
  perform tst.ok(v_code ~ '^[A-Z2-9]{7}$' and v_code = v_code2, 'código de 7 letras e sempre o mesmo');
  perform tst.ok((public.claim_referral(v_code) ->> 'ok')::boolean = false, 'não indica a si mesmo');
  perform tst.denied('select * from referral_codes', 'usuário NÃO lê tabela de códigos');
  perform tst.denied('select public.referral_check(auth.uid())', 'usuário NÃO força prêmio');
  perform tst.denied('select public.referral_apply_pending(auth.uid())', 'usuário NÃO aplica prêmio');

  -- conta antiga não vale; código errado não vale
  perform tst.as_user(velho);
  perform tst.ok((public.claim_referral(v_code) ->> 'msg') = 'conta antiga', 'conta antiga não conta');
  perform tst.as_user('30000000-0000-0000-0000-000000000001');
  perform tst.ok((public.claim_referral('ZZZZZZZ') ->> 'ok')::boolean = false, 'código inválido recusado');

  -- 12 convidados entram pelo link
  for i in 1..12 loop
    u := ('30000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid;
    perform tst.as_user(u);
    r := public.claim_referral(lower(v_code));
    perform tst.ok((r ->> 'ok')::boolean, 'convite ' || i || ' registrado');
  end loop;
  perform tst.as_user('30000000-0000-0000-0000-000000000001');
  perform tst.ok((public.claim_referral(v_code) ->> 'ok')::boolean = false, 'não registra 2 vezes');

  perform tst.as_user(rafa);
  r := public.my_referrals();
  perform tst.ok((r ->> 'invited')::int = 12 and (r ->> 'qualified')::int = 0, 'painel: 12 convidados, 0 aprovados');

  -- convidados cadastram serviço (pendente) — ainda não conta
  for i in 1..12 loop
    u := ('30000000-0000-0000-0000-0000000000' || lpad(i::text, 2, '0'))::uuid;
    perform tst.as_user(u);
    insert into public.workers (user_id, full_name, profession, community, serves_communities, description, whatsapp)
    values (u, 'Convidado ' || i, 'Pintor', (public.community_list())[1], array[(public.community_list())[1]],
            'Pinturas em geral com capricho', '55929912' || lpad(i::text, 5, '0'));
  end loop;
  perform tst.as_root();
  select vip_until into v_until from public.workers where user_id = rafa;
  perform tst.ok(v_until is null, 'sem aprovação: sem VIP');

  -- admin aprova 4: ainda não
  perform tst.as_user(adm);
  update public.workers set status = 'approved' where full_name in ('Convidado 1','Convidado 2','Convidado 3','Convidado 4');
  perform tst.as_root();
  perform tst.ok((select vip_until from public.workers where user_id = rafa) is null, '4 aprovados: ainda sem VIP');

  -- 5º aprovado: ganha 7 dias
  perform tst.as_user(adm);
  update public.workers set status = 'approved' where full_name = 'Convidado 5';
  perform tst.as_root();
  select vip_until into v_until from public.workers where user_id = rafa;
  perform tst.ok(v_until between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour', '5 aprovados: 7 dias de VIP');
  perform tst.ok(exists (select 1 from public.notifications where user_id = rafa and type = 'referral' and title like 'Você ganhou%'), 'aviso do prêmio enviado');

  -- reaprovar (pendente -> aprovado de novo) não conta 2 vezes
  perform tst.as_user(adm);
  update public.workers set status = 'pending' where full_name = 'Convidado 5';
  update public.workers set status = 'approved' where full_name = 'Convidado 5';
  perform tst.as_root();
  perform tst.ok((select count(*) from public.referral_rewards where referrer_id = rafa) = 1, 'reaprovação não conta de novo');

  -- mais 5: mais 7 dias somados
  perform tst.as_user(adm);
  update public.workers set status = 'approved' where full_name in ('Convidado 6','Convidado 7','Convidado 8','Convidado 9','Convidado 10');
  perform tst.as_root();
  select vip_until into v_until2 from public.workers where user_id = rafa;
  perform tst.ok(v_until2 between v_until + interval '6 days 23 hours' and v_until + interval '7 days 1 hour', '10 aprovados: +7 dias (14 no total)');

  perform tst.as_user(rafa);
  r := public.my_referrals();
  perform tst.ok((r ->> 'qualified')::int = 10 and (r ->> 'weeks')::int = 2 and (r ->> 'progress')::int = 0, 'painel: 10 aprovados, 2 semanas, 0/5');
  perform tst.ok(jsonb_array_length(r -> 'people') = 12, 'painel lista os 12 convidados');
  perform tst.ok((select count(*) from jsonb_array_elements(r -> 'people') p where p ->> 'status' = 'analise') = 2, '2 ainda em análise');

  -- limite: 4 semanas por 30 dias
  perform tst.as_root();
  insert into public.referral_rewards (referrer_id, days, applied_at) values (rafa, 7, now()), (rafa, 7, now());
  insert into public.referrals (referred_id, referrer_id, qualified_at)
  select ('30000000-0000-0000-0000-0000000000' || lpad(g.k::text, 2, '0'))::uuid, rafa, now() from generate_series(13, 30) g(k);
  perform tst.ok(public.referral_process_all() = 0, 'limite de 4 semanas no mês segura o prêmio');
  update public.referral_rewards set granted_at = now() - interval '31 days' where referrer_id = rafa;
  perform tst.ok(public.referral_process_all() = 1, 'passado o mês, a rodada diária libera o que ficou');

  -- quem indica sem ser profissional: prêmio fica guardado e entra quando for aprovado
  insert into public.referral_rewards (referrer_id, days) values ('30000000-0000-0000-0000-000000000011', 7);
  perform tst.as_user(adm);
  update public.workers set status = 'approved' where full_name = 'Convidado 11';
  perform tst.as_root();
  perform tst.ok((select vip_until from public.workers where full_name = 'Convidado 11') > now() + interval '6 days', 'VIP guardado entra na aprovação');
  perform tst.ok(not exists (select 1 from public.referral_rewards where referrer_id = '30000000-0000-0000-0000-000000000011' and applied_at is null), 'prêmio marcado como usado');
end $t$;

rollback;
\echo '== indicações: OK =='
