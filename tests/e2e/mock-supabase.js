/* Mock do cliente Supabase para testes de interface (substitui js/vendor/supabase.js).
   Emula as regras do banco (RLS/triggers) de forma simplificada; as regras reais são testadas em tests/db. */
(function () {
  const KEY = 'mockdb', SKEY = 'mocksession';
  const uuid = () => crypto.randomUUID();
  const strip = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function seed() {
    const cats = [['construcao', 'Construção', 'hard-hat'], ['transporte', 'Transporte', 'truck'], ['beleza', 'Beleza', 'scissors'], ['comercio', 'Comércio', 'store'], ['servicos-gerais', 'Serviços Gerais', 'wrench']]
      .map(([slug, name, icon], i) => ({ id: uuid(), slug, name, icon, sort_order: i + 1, active: true }));
    const P = {
      construcao: ['Pedreiro', 'Ajudante de pedreiro', 'Pintor', 'Eletricista', 'Encanador', 'Carpinteiro', 'Servente', 'Azulejista'],
      transporte: ['Motorista de carro', 'Motorista de caminhão', 'Motorista de van', 'Mototaxista', 'Frete e mudanças', 'Transporte de passageiros'],
      beleza: ['Barbeiro', 'Cabeleireiro', 'Manicure', 'Maquiador'],
      comercio: ['Vendedores', 'Lojas', 'Mercadinhos', 'Distribuidoras'],
      'servicos-gerais': ['Diarista', 'Jardineiro', 'Mecânico', 'Técnico de celular', 'Instalador', 'Entregador', 'Cozinheiro'],
    };
    const professions = [];
    cats.forEach((c) => P[c.slug].forEach((name, i) => professions.push({ id: uuid(), category_id: c.id, name, icon: 'briefcase', sort_order: i + 1, active: true })));
    const admin = { id: uuid(), email: 'admin@planalto.test', password: 'admin123' };
    return { categories: cats, professions, users: [admin], admins: [{ user_id: admin.id }], workers: [], worker_photos: [], reports: [], events: [], files: {}, ...v2Seed() };
  }
  // v2: rede social
  function v2Seed() {
    return {
      profiles: [], reviews: [], posts: [], post_likes: [], post_comments: [], follows: [], conversations: [], messages: [], notifications: [], push: [],
      vip_plans: [{ code: 'mensal', name: 'VIP Mensal', price: 14.9, days: 30, active: true }, { code: 'anual', name: 'VIP Anual', price: 149, days: 365, active: true }],
      vip_payments: [], terms_acceptance: [], content_reports: [], user_blocks: [], banned_users: [],
      requests: [], request_replies: [], statuses: [], mural_posts: [], mural_likes: [], mural_comments: [],
      polls: [], poll_votes: [], spotlight: [], scheduled: [], suggestions: [], admin_news: [], news_optout: [],
    };
  }
  const load = () => { try { const d = JSON.parse(localStorage.getItem(KEY)); return d ? { ...v2Seed(), ...d } : seed(); } catch { return seed(); } };
  let db = load();
  const save = () => localStorage.setItem(KEY, JSON.stringify(db));
  save();
  const cfg = new Proxy({}, { get: (_, k) => (window.__MOCK || {})[k] }); // config.js carrega depois deste arquivo

  let session = (() => { try { return JSON.parse(localStorage.getItem(SKEY)); } catch { return null; } })();
  const listeners = [];
  const setSession = (s, event) => {
    session = s; s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY);
    listeners.forEach((cb) => cb(event, s));
  };
  const uid = () => session?.user?.id ?? null;
  const isAdmin = () => !!uid() && db.admins.some((a) => a.user_id === uid());
  const err = (message, code) => ({ message, code });
  const delay = (v) => new Promise((r) => setTimeout(() => r(v), cfg.latency ?? 5));

  // ---------- emulação de triggers ----------
  function workerGuardInsert(row) {
    const w = { id: uuid(), status: 'pending', featured: false, rejection_reason: null, approved_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), services: [], custom_profession: false, ...row };
    if (!isAdmin()) { w.status = 'pending'; w.featured = false; w.rejection_reason = null; w.approved_at = null; }
    return w;
  }
  function workerGuardUpdate(old, patch) {
    const n = { ...old, ...patch, updated_at: new Date().toISOString() };
    if (!isAdmin()) {
      n.user_id = old.user_id; n.featured = old.featured; n.approved_at = old.approved_at; n.rejection_reason = old.rejection_reason; n.status = old.status;
      if (old.status === 'rejected') { n.status = 'pending'; n.rejection_reason = null; }
      else if (old.status === 'approved' && (n.whatsapp !== old.whatsapp || n.full_name !== old.full_name)) { n.status = 'pending'; n.approved_at = null; n.featured = false; }
    } else if (n.status !== old.status) {
      if (n.status === 'approved') { n.approved_at = new Date().toISOString(); n.rejection_reason = null; } else if (n.status === 'pending') n.approved_at = null;
      if (n.status !== 'approved') n.featured = false;
    }
    return n;
  }
  const CHECKS = {
    workers(w) {
      if (!/^55[1-9][0-9]9[0-9]{8}$/.test(w.whatsapp ?? '')) return err('violates check constraint "workers_whatsapp_check"', '23514');
      if (!["Adrianópolis", "Aleixo", "Alvorada", "Armando Mendes", "Bairro da Paz", "Betânia", "Cachoeirinha", "Centro", "Chapada", "Cidade de Deus", "Cidade Nova", "Colônia Antônio Aleixo", "Colônia Japonesa", "Colônia Oliveira Machado", "Colônia Santo Antônio", "Colônia Terra Nova", "Compensa", "Coroado", "Crespo", "Distrito Industrial I", "Distrito Industrial II", "Dom Pedro", "Educandos", "Flores", "Gilberto Mestrinho", "Glória", "Japiim", "Jorge Teixeira", "Lago Azul", "Lírio do Vale", "Mauazinho", "Monte das Oliveiras", "Morro da Liberdade", "Nossa Senhora Aparecida", "Nossa Senhora das Graças", "Nova Cidade", "Nova Esperança", "Novo Aleixo", "Novo Israel", "Parque 10 de Novembro", "Petrópolis", "Planalto", "Ponta Negra", "Praça 14 de Janeiro", "Presidente Vargas", "Puraquequara", "Raiz", "Redenção", "Santa Etelvina", "Santa Luzia", "Santo Agostinho", "Santo Antônio", "São Francisco", "São Geraldo", "São Jorge", "São José Operário", "São Lázaro", "São Raimundo", "Tancredo Neves", "Tarumã", "Tarumã-Açu", "Vila Buriti", "Vila da Prata", "Zumbi dos Palmares"].includes(w.community)) return err('violates check constraint "workers_community_check"', '23514');
      if (!w.serves_communities?.length) return err('violates check constraint "workers_serves_communities_check"', '23514');
      if ((w.description ?? '').trim().length < 10) return err('violates check constraint "workers_description_check"', '23514');
      return null;
    },
  };

  // ---------- visão pública ----------
  const catOf = (id) => db.categories.find((c) => c.id === id);
  const publicView = () => db.workers.filter((w) => w.status === 'approved').map((w) => ({
    id: w.id, full_name: w.full_name, photo_path: w.photo_path, profession: w.profession, profession_id: w.profession_id, category_id: w.category_id,
    category_slug: catOf(w.category_id)?.slug ?? null, category_name: catOf(w.category_id)?.name ?? null, community: w.community, serves_communities: w.serves_communities,
    description: w.description, services: w.services, whatsapp: w.whatsapp, featured: w.featured, created_at: w.created_at, approved_at: w.approved_at,
    gallery: db.worker_photos.filter((p) => p.worker_id === w.id).sort((a, b) => a.sort_order - b.sort_order).map((p) => p.path),
    vip: !!w.vip_until && new Date(w.vip_until) > new Date(),
    rating_avg: (() => { const r = db.reviews.filter((x) => x.worker_id === w.id); return r.length ? Math.round((r.reduce((a, x) => a + x.rating, 0) / r.length) * 10) / 10 : null; })(),
    rating_count: db.reviews.filter((x) => x.worker_id === w.id).length,
    followers_count: db.follows.filter((x) => x.worker_id === w.id).length,
  }));

  // ---------- v2: helpers e views ----------
  const now = () => new Date().toISOString();
  const workerOf = (id) => db.workers.find((w) => w.id === id);
  const approvedWorkerOfUser = (u) => db.workers.find((w) => w.user_id === u && w.status === 'approved');
  const person = (u) => { const w = approvedWorkerOfUser(u); const p = db.profiles.find((x) => x.user_id === u); return { name: w?.full_name ?? p?.display_name ?? 'Usuário', photo: w?.photo_path ?? null, worker_id: w?.id ?? null }; };
  const hasName = (u) => db.profiles.some((x) => x.user_id === u) || db.workers.some((w) => w.user_id === u);
  const notify = (to, type, title, body, link) => { if (!to || to === uid()) return; db.notifications.push({ id: db.notifications.length + 1, user_id: to, type, title, body: body ?? null, link, read_at: null, created_at: now() }); };
  const isParticipant = (c) => c && (c.client_id === uid() || workerOf(c.worker_id)?.user_id === uid());
  const views = {
    reviews_public: () => db.reviews.filter((r) => workerOf(r.worker_id)?.status === 'approved' && !blockedByMe(r.author_id)).map((r) => { const a = person(r.author_id); return { ...r, author_id: undefined, author_name: a.name, author_photo: a.photo, author_worker_id: a.worker_id, is_mine: r.author_id === uid() }; }),
    posts_public: () => db.posts.filter((p) => workerOf(p.worker_id)?.status === 'approved' && !blockedByMe(p.author_id)).map((p) => { const w = workerOf(p.worker_id); return {
      id: p.id, worker_id: p.worker_id, body: p.body, photos: p.photos, created_at: p.created_at, worker_name: w.full_name, worker_photo: w.photo_path, worker_profession: w.profession,
      worker_community: w.community, worker_vip: !!w.vip_until && new Date(w.vip_until) > new Date(), likes_count: db.post_likes.filter((l) => l.post_id === p.id).length,
      comments_count: db.post_comments.filter((c) => c.post_id === p.id).length, liked_by_me: db.post_likes.some((l) => l.post_id === p.id && l.user_id === uid()),
      is_mine: p.author_id === uid(), following_author: db.follows.some((f) => f.worker_id === p.worker_id && f.follower_id === uid()),
      views_count: p.views || 0, vip_boost: !!w.vip_until && new Date(w.vip_until) > new Date() && (Date.now() - new Date(p.created_at)) < 7 * 864e5 }; }),
    post_comments_public: () => db.post_comments.filter((c) => !blockedByMe(c.author_id)).map((c) => { const a = person(c.author_id); const p = db.posts.find((x) => x.id === c.post_id);
      return { id: c.id, post_id: c.post_id, body: c.body, created_at: c.created_at, author_name: a.name, author_photo: a.photo, author_worker_id: a.worker_id, is_mine: c.author_id === uid(), can_delete: c.author_id === uid() || p?.author_id === uid() || isAdmin() }; }),
  };

  const firstN = (n) => String(n || 'Usuário').split(' ')[0];
  const okUser = (u) => !blockedByMe(u) && !db.banned_users.some((b) => b.user_id === u);
  Object.assign(views, {
    requests_public: () => db.requests.filter((r) => (r.author_id === uid() || (r.status === 'open' && new Date(r.expires_at) > new Date())) && okUser(r.author_id)).map((r) => {
      const c = catOf(r.category_id); const me = db.workers.find((w) => w.user_id === uid() && w.status === 'approved');
      return { id: r.id, title: r.title, body: r.body, community: r.community, status: r.status, created_at: r.created_at, expires_at: r.expires_at, category_id: r.category_id,
        category_name: c?.name ?? null, category_slug: c?.slug ?? null, category_icon: c?.icon ?? null, author_name: firstN(person(r.author_id).name), is_mine: r.author_id === uid(),
        replies_count: db.request_replies.filter((x) => x.request_id === r.id).length, i_replied: db.request_replies.some((x) => x.request_id === r.id && x.author_id === uid()),
        for_me: !!me && me.category_id === r.category_id && (me.community === r.community || (me.serves_communities || []).includes(r.community)) };
    }),
    request_replies_public: () => db.request_replies.filter((x) => { const r = db.requests.find((q) => q.id === x.request_id); return r && (r.author_id === uid() || x.author_id === uid() || isAdmin()) && workerOf(x.worker_id)?.status === 'approved'; })
      .map((x) => { const w = workerOf(x.worker_id); return { id: x.id, request_id: x.request_id, body: x.body, created_at: x.created_at, worker_id: x.worker_id, worker_name: w.full_name, worker_photo: w.photo_path, worker_profession: w.profession, worker_whatsapp: w.whatsapp, is_mine: x.author_id === uid() }; }),
    statuses_public: () => db.statuses.filter((x) => new Date(x.expires_at) > new Date() && workerOf(x.worker_id)?.status === 'approved' && okUser(x.author_id)).map((x) => { const w = workerOf(x.worker_id);
      return { id: x.id, worker_id: x.worker_id, body: x.body, photo: x.photo, created_at: x.created_at, expires_at: x.expires_at, worker_name: w.full_name, worker_photo: w.photo_path, worker_profession: w.profession,
        is_mine: x.author_id === uid(), following: db.follows.some((f) => f.worker_id === x.worker_id && f.follower_id === uid()) }; }),
    mural_public: () => db.mural_posts.filter((m) => okUser(m.author_id)).map((m) => { const a = person(m.author_id);
      return { id: m.id, kind: m.kind, community: m.community, body: m.body, photo: m.photo, created_at: m.created_at, author_name: a.name, author_photo: a.photo, author_worker_id: a.worker_id,
        is_mine: m.author_id === uid(), likes_count: db.mural_likes.filter((l) => l.post_id === m.id).length, comments_count: db.mural_comments.filter((c) => c.post_id === m.id).length,
        liked_by_me: db.mural_likes.some((l) => l.post_id === m.id && l.user_id === uid()) }; }),
    admin_news_public: () => db.admin_news.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, created_at: n.created_at })),
    spotlight_public: () => db.spotlight.filter((x) => new Date(x.ends_at) > new Date() && workerOf(x.worker_id)?.status === 'approved').map((x) => ({ worker_id: x.worker_id, blurb: x.blurb, ends_at: x.ends_at })).slice(-1),
    polls_public: () => db.polls.map((p) => ({ id: p.id, question: p.question, community: p.community, created_at: p.created_at, closes_at: p.closes_at,
      is_open: !p.closed && (!p.closes_at || new Date(p.closes_at) > new Date()),
      total_votes: db.poll_votes.filter((v) => v.poll_id === p.id).length,
      my_option: db.poll_votes.find((v) => v.poll_id === p.id && v.user_id === uid())?.option_id ?? null,
      options: p.options.map((o) => ({ id: o.id, label: o.label, votes: db.poll_votes.filter((v) => v.option_id === o.id).length })) })),
    mural_comments_public: () => db.mural_comments.filter((c) => okUser(c.author_id)).map((c) => { const a = person(c.author_id); const m = db.mural_posts.find((x) => x.id === c.post_id);
      return { id: c.id, post_id: c.post_id, body: c.body, created_at: c.created_at, author_name: a.name, author_photo: a.photo, author_worker_id: a.worker_id, is_mine: c.author_id === uid(),
        can_delete: c.author_id === uid() || m?.author_id === uid() || isAdmin() }; }),
  });

  // ---------- RPCs ----------
  const authorOf = (type, id) => {
    if (type === 'post') return db.posts.find((x) => x.id === id)?.author_id;
    if (type === 'comment') return db.post_comments.find((x) => x.id === id)?.author_id;
    if (type === 'review') return db.reviews.find((x) => x.id === id)?.author_id;
    if (type === 'worker') return workerOf(id)?.user_id;
    if (type === 'request') return db.requests.find((x) => x.id === id)?.author_id;
    if (type === 'status') return db.statuses.find((x) => x.id === id)?.author_id;
    if (type === 'mural') return db.mural_posts.find((x) => x.id === id)?.author_id;
    if (type === 'mural_comment') return db.mural_comments.find((x) => x.id === id)?.author_id;
    if (type === 'conversation') { const c = db.conversations.find((x) => x.id === id); return c && (c.client_id === uid() ? workerOf(c.worker_id).user_id : c.client_id); }
    return null;
  };
  const blockedByMe = (u) => db.user_blocks.some((b) => b.blocker_id === uid() && b.blocked_id === u);
  const rpcs = {
    my_referrals() {
      if (!uid()) throw err('Entre na sua conta.', '42501');
      db.referral_codes ||= []; db.referrals ||= [];
      let c = db.referral_codes.find((x) => x.user_id === uid());
      if (!c) { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c = { user_id: uid(), code: Array.from({ length: 7 }, () => A[Math.floor(Math.random() * A.length)]).join('') }; db.referral_codes.push(c); save(); }
      const mine = db.referrals.filter((r) => r.referrer_id === uid());
      const st = (r) => { const w = db.workers.find((x) => x.user_id === r.referred_id); return w?.status === 'approved' ? 'ok' : w?.status === 'pending' ? 'analise' : w?.status === 'rejected' ? 'recusado' : 'sem_cadastro'; };
      const q = mine.filter((r) => st(r) === 'ok').length;
      return { code: c.code, invited: mine.length, qualified: q, progress: q % 5, weeks: Math.floor(q / 5), pending_days: 0, month_weeks: 0,
        people: mine.map((r) => ({ name: (db.workers.find((x) => x.user_id === r.referred_id)?.full_name || db.profiles?.find((x) => x.user_id === r.referred_id)?.display_name || 'Convidado').split(' ')[0], created_at: r.created_at, status: st(r) })) };
    },
    claim_referral(a) {
      if (!uid()) return { ok: false };
      db.referral_codes ||= []; db.referrals ||= [];
      const c = db.referral_codes.find((x) => x.code === String(a.p_code || '').toUpperCase());
      if (!c || c.user_id === uid() || db.referrals.some((r) => r.referred_id === uid())) return { ok: false };
      db.referrals.push({ referred_id: uid(), referrer_id: c.user_id, created_at: now() }); save(); return { ok: true };
    },
    feed_random(a) {
      let rows = views.posts_public(); if (a.p_workers) rows = rows.filter((r) => a.p_workers.includes(r.worker_id));
      const h = (x) => [...(x + a.p_seed)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
      rows.sort((x, y) => Number(y.vip_boost) - Number(x.vip_boost) || h(x.id) - h(y.id));
      return rows.slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 15));
    },
    view_posts(a) { (a.p_ids || []).forEach((id) => { const p = db.posts.find((x) => x.id === id); if (p) p.views = (p.views || 0) + 1; }); save(); return null; },
    close_request(a) { const r = db.requests.find((x) => x.id === a.p_id); if (r && (r.author_id === uid() || isAdmin())) { r.status = 'closed'; save(); } return null; },
    worker_achievements(a) {
      const w = workerOf(a.p_worker); if (!w || w.status !== 'approved') return null;
      const rv = db.reviews.filter((r) => r.worker_id === w.id); const avg = rv.length ? rv.reduce((n, r) => n + r.rating, 0) / rv.length : 0;
      const gal = db.worker_photos.filter((x) => x.worker_id === w.id).length;
      return { perfil_completo: !!w.photo_path && (w.description || '').length >= 40 && (w.services || []).length >= 1 && gal >= 1, galeria: gal >= 3, primeira_avaliacao: rv.length >= 1,
        bem_avaliado: rv.length >= 3 && avg >= 4.5, queridinho: rv.length >= 10, ativo: db.posts.filter((p) => p.worker_id === w.id).length >= 3,
        seguido: db.follows.filter((f) => f.worker_id === w.id).length >= 10, prestativo: db.request_replies.filter((x) => x.worker_id === w.id).length >= 3, vip: !!w.vip_until && new Date(w.vip_until) > new Date() };
    },
    worker_of_week() {
      const sc = (w) => db.reviews.filter((r) => r.worker_id === w.id && r.rating >= 4).length * 5 + db.posts.filter((p) => p.worker_id === w.id).length * 2 + db.statuses.filter((s) => s.worker_id === w.id).length + db.request_replies.filter((x) => x.worker_id === w.id).length * 3;
      const best = publicView().map((w) => [w, sc(w)]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0];
      return best ? [best[0]] : [];
    },
    my_standing() { return { terms_version: db.terms_acceptance.find((t) => t.user_id === uid())?.version ?? null, banned: db.banned_users.some((b) => b.user_id === uid()) }; },
    report_content(a) {
      if (!uid()) throw err('Entre na sua conta para denunciar.', '42501');
      const author = authorOf(a.p_type, a.p_id); if (!author) throw err('Conteúdo não encontrado.', 'P0001');
      if (author === uid()) throw err('Você não pode denunciar o seu próprio conteúdo.', 'P0001');
      db.content_reports.push({ id: uuid(), target_type: a.p_type, target_id: a.p_id, target_user_id: author, reporter_id: uid(), reason: a.p_reason, details: a.p_details, status: 'open', created_at: now() }); save(); return null;
    },
    block_author(a) {
      const author = authorOf(a.p_type, a.p_id); if (!author || author === uid()) throw err('Pessoa não encontrada.', 'P0001');
      if (!blockedByMe(author)) db.user_blocks.push({ blocker_id: uid(), blocked_id: author, created_at: now() }); save(); return null;
    },
    my_blocks() { return db.user_blocks.filter((b) => b.blocker_id === uid()).map((b) => ({ blocked_id: b.blocked_id, name: person(b.blocked_id).name, photo_path: person(b.blocked_id).photo, created_at: b.created_at })); },
    unblock(a) { db.user_blocks = db.user_blocks.filter((b) => !(b.blocker_id === uid() && b.blocked_id === a.p_user)); save(); return null; },
    admin_content_reports() { if (!isAdmin()) throw err('Acesso negado.', '42501'); return db.content_reports.map((r) => ({ ...r, author_name: person(r.target_user_id).name, reporter_name: person(r.reporter_id).name, author_banned: false })); },
    start_conversation({ p_worker }) {
      if (!uid()) throw err('Entre na sua conta para mandar mensagem.', '42501');
      const w = workerOf(p_worker);
      if (!w || w.status !== 'approved') throw err('Profissional não encontrado.', 'P0001');
      if (w.user_id === uid()) throw err('Este é o seu próprio perfil.', 'P0001');
      if (!hasName(uid())) throw err('Informe seu nome antes de mandar mensagem.', 'P0001');
      let c = db.conversations.find((x) => x.client_id === uid() && x.worker_id === p_worker);
      if (!c) { c = { id: uuid(), client_id: uid(), worker_id: p_worker, created_at: now(), last_message_at: now() }; db.conversations.push(c); save(); }
      return c.id;
    },
    my_conversations() {
      return db.conversations.filter(isParticipant).map((c) => {
        const w = workerOf(c.worker_id), mineClient = c.client_id === uid(), other = mineClient ? { name: w.full_name, photo: w.photo_path } : person(c.client_id);
        const ms = db.messages.filter((m) => m.conversation_id === c.id); const last = ms[ms.length - 1];
        return { id: c.id, worker_id: c.worker_id, i_am_worker: !mineClient, other_name: other.name, other_photo: other.photo, last_body: last?.body ?? null, last_at: last?.created_at ?? c.created_at, last_from_me: last ? last.sender_id === uid() : null, unread: ms.filter((m) => m.sender_id !== uid() && !m.read_at).length };
      });
    },
    conversation_info({ p_conv }) {
      const c = db.conversations.find((x) => x.id === p_conv); if (!isParticipant(c)) return [];
      const w = workerOf(c.worker_id), mineClient = c.client_id === uid(), other = mineClient ? { name: w.full_name, photo: w.photo_path } : person(c.client_id);
      return [{ id: c.id, worker_id: c.worker_id, i_am_worker: !mineClient, other_name: other.name, other_photo: other.photo, whatsapp: mineClient ? w.whatsapp : null }];
    },
    mark_conversation_read({ p_conv }) {
      db.messages.filter((m) => m.conversation_id === p_conv && m.sender_id !== uid()).forEach((m) => { m.read_at = m.read_at ?? now(); });
      db.notifications.filter((n) => n.user_id === uid() && n.link === '#/mensagens/' + p_conv).forEach((n) => { n.read_at = n.read_at ?? now(); }); save(); return null;
    },
    my_badges() {
      return { notifications: db.notifications.filter((n) => n.user_id === uid() && !n.read_at && n.type !== 'message').length,
        messages: db.messages.filter((m) => m.sender_id !== uid() && !m.read_at && isParticipant(db.conversations.find((c) => c.id === m.conversation_id))).length };
    },
    mark_notifications_read() { db.notifications.filter((n) => n.user_id === uid() && n.type !== 'message').forEach((n) => { n.read_at = n.read_at ?? now(); }); save(); return null; },
    save_push_subscription(a) { db.push.push({ user_id: uid(), endpoint: a.p_endpoint }); save(); return null; },
    remove_push_subscription() { return null; },
    admin_security_status() {
      const a = db.admins.find((x) => x.user_id === uid()); if (!a) return null;
      const em = session?.user?.email || ''; const masked = em ? em.slice(0, 2) + '•••••@' + em.split('@')[1] : null;
      return { mfa_required: !!a.mfa_required, method: a.mfa_method || 'totp', whatsapp: a.whatsapp || null, email: masked, aal: 'aal1', ok: isAdmin() && (!a.mfa_required || !!session?.wa) };
    },
    admin_wa_verify({ p_code }) {
      const a = db.admins.find((x) => x.user_id === uid()); if (!a) return { ok: false, msg: 'Acesso negado.' };
      if (!window.__waCode || p_code !== window.__waCode) return { ok: false, msg: 'Código errado. Confira a mensagem no WhatsApp.' };
      const enabled = !a.mfa_required || a.mfa_method !== (window.__codeChannel || 'whatsapp') || (window.__waPhone && window.__waPhone !== a.whatsapp);
      if (window.__waPhone) a.whatsapp = window.__waPhone;
      const ch = window.__codeChannel || 'whatsapp';
      a.mfa_required = true; a.mfa_method = ch; window.__waCode = null; window.__waPhone = null;
      session = { ...session, wa: true }; localStorage.setItem(SKEY, JSON.stringify(session)); save();
      return { ok: true, enabled };
    },
    admin_touch() { return isAdmin() ? { mfa_required: false, aal: 'aal1', ok: true } : null; },
    admin_security_log() { return isAdmin() ? { audit: [{ at: now(), action: 'admin_acesso', actor_name: 'Admin', details: null }], events: [], events_24h: 0 } : null; },
    admin_overview() {
      if (!isAdmin()) throw err('Acesso negado.', '42501');
      return { users: db.users.length, clients: db.users.filter((u) => !db.workers.some((w) => w.user_id === u.id)).length, posts_7d: db.posts.length, reviews_7d: db.reviews.length,
        messages_7d: db.messages.length, pending: db.workers.filter((w) => w.status === 'pending').length, reports_open: db.reports.filter((r) => r.status === 'open').length, push_devices: db.push.length, banned: 0 };
    },
    admin_vip_workers() { if (!isAdmin()) throw err('Acesso negado.', '42501'); return db.workers.filter((w) => w.vip_until && new Date(w.vip_until) > new Date()).map((w) => ({ id: w.id, full_name: w.full_name, profession: w.profession, vip_until: w.vip_until })); },
    admin_create_poll(a) {
      if (!isAdmin()) return null;
      const opts = (a.p_options || []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean);
      if (opts.length < 2 || opts.length > 6) throw err('Coloque de 2 a 6 opções.', 'P0001');
      const p = { id: uuid(), question: String(a.p_question).trim(), community: a.p_community || null, created_by: uid(), created_at: now(), closed: false,
        closes_at: a.p_days ? new Date(Date.now() + a.p_days * 864e5).toISOString() : null, options: opts.map((label, i) => ({ id: uuid(), label, position: i + 1 })) };
      db.polls.push(p);
      if (a.p_notify) db.users.forEach((u) => notify(u.id, 'broadcast', 'Nova enquete: sua opinião conta!', p.question, '#/enquetes'));
      save(); return p.id;
    },
    admin_set_spotlight(a) {
      if (!isAdmin()) return null;
      const w = workerOf(a.p_worker); if (!w || w.status !== 'approved') throw err('Escolha um profissional aprovado.', 'P0001');
      db.spotlight.forEach((x) => { if (new Date(x.ends_at) > new Date()) x.ends_at = now(); });
      const row = { id: uuid(), worker_id: w.id, blurb: String(a.p_blurb).trim(), ends_at: new Date(Date.now() + a.p_days * 864e5).toISOString() };
      db.spotlight.push(row);
      if (a.p_notify) db.users.forEach((u) => notify(u.id, 'broadcast', 'Profissional da semana: ' + w.full_name, row.blurb, '#/profissional/' + w.id));
      save(); return row.id;
    },
    admin_clear_spotlight() { if (isAdmin()) { db.spotlight.forEach((x) => { x.ends_at = now(); }); save(); } return null; },
    admin_schedule_broadcast(a) {
      if (!isAdmin()) return null;
      if (new Date(a.p_send_at) < new Date()) throw err('Escolha um horário no futuro.', 'P0001');
      const r = { id: uuid(), title: a.p_title, body: a.p_body, link: a.p_link, audience: a.p_audience, send_at: a.p_send_at, sent_at: null, sent_count: null, created_at: now() };
      db.scheduled.push(r); save(); return r.id;
    },
    admin_list_scheduled() { return isAdmin() ? db.scheduled : []; },
    admin_cancel_scheduled(a) { if (isAdmin()) { db.scheduled = db.scheduled.filter((x) => x.id !== a.p_id || x.sent_at); save(); } return null; },
    send_suggestion(a) {
      if (!uid()) throw err('Entre na sua conta para enviar.', 'P0001');
      if (String(a.p_body || '').trim().length < 5) throw err('Escreva um pouco mais.', 'P0001');
      const r = { id: uuid(), user_id: uid(), kind: a.p_kind, body: String(a.p_body).trim(), status: 'new', created_at: now() };
      db.suggestions.push(r); save(); return r.id;
    },
    admin_list_suggestions(a) { return isAdmin() ? db.suggestions.filter((x) => !a.p_status || x.status === a.p_status).map((x) => ({ ...x, author: person(x.user_id).name || 'Anônimo' })) : []; },
    admin_set_suggestion(a) { if (isAdmin()) { const r = db.suggestions.find((x) => x.id === a.p_id); if (r) { r.status = a.p_status; save(); } } return null; },
    admin_engagement() {
      if (!isAdmin()) return null;
      return { polls_open: db.polls.filter((x) => !x.closed).length, votes_7d: db.poll_votes.length, votes_total: db.poll_votes.length,
        suggestions_new: db.suggestions.filter((x) => x.status === 'new').length, signups_7d: db.users.length, signups_prev_7d: 0,
        scheduled_pending: db.scheduled.filter((x) => !x.sent_at).length, spotlight_worker: null };
    },
    admin_post_news(a) {
      if (!isAdmin()) return null;
      if (String(a.p_title || '').trim().length < 3) throw err('Escreva um título.', 'P0001');
      db.admin_news.push({ id: uuid(), title: String(a.p_title).trim(), body: String(a.p_body || '').trim(), link: a.p_link || null, created_at: now() });
      let n = 0; db.users.forEach((u) => { if (!db.news_optout.some((o) => o.user_id === u.id)) { notify(u.id, 'news', a.p_title, a.p_body || 'Toque para ver a novidade.', '#/novidades'); n++; } });
      save(); return n;
    },
    admin_delete_news(a) { if (isAdmin()) { db.admin_news = db.admin_news.filter((x) => x.id !== a.p_id); save(); } return null; },
    my_news_follow() { return !!uid() && !db.news_optout.some((o) => o.user_id === uid()); },
    set_news_follow(a) {
      if (!uid()) throw err('Entre na sua conta.', 'P0001');
      db.news_optout = db.news_optout.filter((o) => o.user_id !== uid());
      if (!a.p_follow) db.news_optout.push({ user_id: uid() });
      save(); return !!a.p_follow;
    },
    admin_broadcast(a) {
      if (!isAdmin()) throw err('Acesso negado.', '42501');
      let n = 0; db.users.forEach((u) => { if (u.id !== uid()) { notify(u.id, 'broadcast', a.p_title, a.p_body, a.p_link); n++; } }); save(); return n;
    },
    admin_vip_stats() {
      if (!isAdmin()) throw err('Acesso negado.', '42501');
      return { vip_active: db.workers.filter((w) => w.vip_until && new Date(w.vip_until) > new Date()).length, paid_30d: 0, paid_total: 0, recent: [] };
    },
    search_workers(a) {
      let rows = publicView();
      if (a.p_featured !== null && a.p_featured !== undefined) rows = rows.filter((w) => w.featured === a.p_featured);
      if (a.p_category) rows = rows.filter((w) => w.category_slug === a.p_category);
      if (a.p_community) rows = rows.filter((w) => w.community === a.p_community || w.serves_communities.includes(a.p_community));
      if (a.p_profession) rows = rows.filter((w) => strip(w.profession) === strip(a.p_profession));
      if (a.p_service) rows = rows.filter((w) => strip(w.services.join(' ')).includes(strip(a.p_service)));
      const terms = (a.p_terms ?? []).map((t) => strip(t).trim()).filter(Boolean);
      const full = (w) => strip([w.profession, w.category_name, w.full_name, w.description, w.services.join(' '), w.community].join(' '));
      const key = (w) => strip([w.profession, w.category_name].join(' '));
      rows = rows.filter((w) => terms.every((t) => full(w).includes(t)));
      const rank = (w) => (a.p_sort === 'recent' ? 0 : terms.every((t) => key(w).includes(t)) ? 0 : 1);
      rows.sort((x, y) => rank(x) - rank(y) || (a.p_sort === 'recent' ? 0 : Number(y.featured) - Number(x.featured)) || (y.approved_at ?? y.created_at).localeCompare(x.approved_at ?? x.created_at));
      return rows.slice(a.p_offset ?? 0, (a.p_offset ?? 0) + (a.p_limit ?? 24));
    },
    track_event(a) {
      if (!['visit', 'search', 'profile_view', 'whatsapp_click'].includes(a.p_type)) return null;
      if (a.p_worker && !db.workers.some((w) => w.id === a.p_worker && w.status === 'approved')) return null;
      db.events.push({ type: a.p_type, worker_id: a.p_worker, community: a.p_community, term: a.p_term, created_at: new Date().toISOString() }); return null;
    },
    delete_my_account() {
      if (!uid()) throw err('Não autenticado.', '42501');
      const id = uid();
      db.workers.filter((w) => w.user_id === id).forEach((w) => { db.worker_photos = db.worker_photos.filter((p) => p.worker_id !== w.id); });
      db.workers = db.workers.filter((w) => w.user_id !== id);
      db.admins = db.admins.filter((a) => a.user_id !== id);
      db.users = db.users.filter((u) => u.id !== id); save(); return null;
    },
    my_stats() {
      const w = db.workers.find((x) => x.user_id === uid());
      const ev = db.events.filter((e) => w && e.worker_id === w.id);
      const c = (t) => ev.filter((e) => e.type === t).length;
      return { profile_views_30d: c('profile_view'), whatsapp_clicks_30d: c('whatsapp_click'), profile_views_total: c('profile_view'), whatsapp_clicks_total: c('whatsapp_click') };
    },
    admin_stats() {
      if (!isAdmin()) throw err('Acesso negado.', '42501');
      const ws = db.workers, ev = db.events, n = (t) => ev.filter((e) => e.type === t).length;
      const group = (key) => Object.entries(ws.filter((w) => w.status === 'approved').reduce((m, w) => { const k = key(w); m[k] = (m[k] || 0) + 1; return m; }, {})).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
      const daily = Array.from({ length: 14 }, (_, i) => { const d = new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10); return { day: d, visits: ev.filter((e) => e.type === 'visit' && e.created_at.slice(0, 10) === d).length, whatsapp: ev.filter((e) => e.type === 'whatsapp_click' && e.created_at.slice(0, 10) === d).length, signups: ws.filter((w) => w.created_at.slice(0, 10) === d).length }; });
      const searches = {}; ev.filter((e) => e.type === 'search' && e.term).forEach((e) => { const k = e.term.toLowerCase(); searches[k] = (searches[k] || 0) + 1; });
      return {
        workers: { total: ws.length, pending: ws.filter((w) => w.status === 'pending').length, approved: ws.filter((w) => w.status === 'approved').length, rejected: ws.filter((w) => w.status === 'rejected').length, featured: ws.filter((w) => w.featured).length },
        reports_open: db.reports.filter((r) => r.status === 'open').length,
        events_30d: { visit: n('visit'), search: n('search'), profile_view: n('profile_view'), whatsapp_click: n('whatsapp_click') },
        by_community: group((w) => w.community), by_category: group((w) => catOf(w.category_id)?.name ?? 'Outras'), daily,
        top_workers: ws.map((w) => ({ id: w.id, name: w.full_name, profession: w.profession, views: ev.filter((e) => e.worker_id === w.id && e.type === 'profile_view').length, clicks: ev.filter((e) => e.worker_id === w.id && e.type === 'whatsapp_click').length })).filter((x) => x.views || x.clicks).sort((a, b) => b.views - a.views).slice(0, 5),
        top_searches: Object.entries(searches).map(([term, count]) => ({ term, count })).sort((a, b) => b.count - a.count).slice(0, 8),
      };
    },
  };

  // ---------- query builder ----------
  class Q {
    constructor(table) { this.t = table; this.f = []; this.op = 'select'; this.ord = []; this.lim = null; this.rng = null; this.want = 'many'; this.ret = false; }
    select() { if (this.op === 'select') this.op = 'select'; else this.ret = true; return this; }
    insert(r) { this.op = 'insert'; this.payload = r; return this; }
    update(r) { this.op = 'update'; this.payload = r; return this; }
    delete() { this.op = 'delete'; return this; }
    upsert(r) { this.op = 'upsert'; this.payload = r; return this; }
    lt(c, v) { this.f.push((r) => r[c] < v); return this; }
    not(c, op, v) { this.f.push((r) => (op === 'is' && v === null ? r[c] != null : r[c] !== v)); return this; }
    eq(c, v) { this.f.push((r) => r[c] === v); return this; }
    in(c, vs) { this.f.push((r) => vs.includes(r[c])); return this; }
    or(expr) {
      const parts = expr.split(',').map((p) => p.match(/^(\w+)\.ilike\.(.*)$/));
      this.f.push((r) => parts.some((m) => m && strip(r[m[1]]).includes(strip(m[2].replace(/%/g, '')))));
      return this;
    }
    order(c, o = {}) { this.ord.push([c, o.ascending !== false]); return this; }
    limit(n) { this.lim = n; return this; }
    range(a, b) { this.rng = [a, b]; return this; }
    single() { this.want = 'single'; return this; }
    maybeSingle() { this.want = 'maybe'; return this; }
    then(res, rej) { return delay().then(() => this.exec()).then(res, rej); }
    exec() {
      try { return this.run(); } catch (e) { return { data: null, error: e.message ? e : err(String(e)) }; }
    }
    table() {
      const t = this.t;
      if (t === 'workers_public') return publicView();
      if (views[t]) return views[t]();
      return db[t];
    }
    visible(rows) {
      const t = this.t;
      if (t === 'categories' || t === 'professions') return rows.filter((r) => r.active || isAdmin());
      if (t === 'admins') return rows.filter((r) => r.user_id === uid());
      if (t === 'workers') { if (!uid()) throw err('permission denied for table workers', '42501'); return rows.filter((r) => r.user_id === uid() || isAdmin()); }
      if (t === 'worker_photos') return rows.filter((r) => { const w = db.workers.find((x) => x.id === r.worker_id); return w && (w.status === 'approved' || w.user_id === uid() || isAdmin()); });
      if (t === 'reports') { if (!isAdmin()) throw err('permission denied for table reports', '42501'); return rows; }
      if (['profiles', 'follows', 'post_likes', 'notifications', 'messages', 'reviews', 'posts', 'post_comments', 'vip_payments'].includes(t) && !uid()) throw err('permission denied for table ' + t, '42501');
      if (t === 'profiles') return rows.filter((r) => r.user_id === uid());
      if (t === 'follows') return rows.filter((r) => r.follower_id === uid());
      if (t === 'post_likes') return rows.filter((r) => r.user_id === uid());
      if (t === 'notifications') return rows.filter((r) => r.user_id === uid());
      if (t === 'vip_payments') return rows.filter((r) => r.user_id === uid() || isAdmin());
      if (t === 'messages') return rows.filter((m) => isParticipant(db.conversations.find((c) => c.id === m.conversation_id)));
      if (t === 'reviews') return rows.filter((r) => r.author_id === uid() || workerOf(r.worker_id)?.user_id === uid() || isAdmin());
      if (t === 'posts') return rows.filter((r) => r.author_id === uid() || isAdmin());
      if (t === 'polls') { if (!isAdmin()) throw err('permission denied for table polls', '42501'); return rows; }
      if (t === 'poll_votes') { if (!uid()) throw err('permission denied for table poll_votes', '42501'); return rows.filter((r) => r.user_id === uid()); }
      if (['requests', 'request_replies', 'statuses', 'mural_posts', 'mural_comments', 'mural_likes'].includes(t)) {
        if (!uid()) throw err('permission denied for table ' + t, '42501');
        if (t === 'mural_likes') return rows.filter((r) => r.user_id === uid());
        if (t === 'mural_comments') return rows.filter((r) => r.author_id === uid() || db.mural_posts.find((m) => m.id === r.post_id)?.author_id === uid() || isAdmin());
        return rows.filter((r) => r.author_id === uid() || isAdmin());
      }
      if (t === 'post_comments') return rows.filter((r) => r.author_id === uid() || db.posts.find((p) => p.id === r.post_id)?.author_id === uid() || isAdmin());
      return rows;
    }
    shape(rows) {
      let r = rows.filter((x) => this.f.every((fn) => fn(x)));
      for (const [c, asc] of [...this.ord].reverse()) r = [...r].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
      if (this.rng) r = r.slice(this.rng[0], this.rng[1] + 1);
      if (this.lim != null) r = r.slice(0, this.lim);
      return r;
    }
    finish(rows) {
      if (this.want === 'single') { if (rows.length !== 1) return { data: null, error: err('JSON object requested, multiple (or no) rows returned', 'PGRST116') }; return { data: rows[0], error: null }; }
      if (this.want === 'maybe') return { data: rows[0] ?? null, error: null };
      return { data: rows, error: null };
    }
    run() {
      const t = this.t;
      if (this.op === 'select') return this.finish(this.shape(this.visible(this.table())).map((r) => ({ ...r })));
      const writeAdmin = ['categories', 'professions', 'vip_plans', 'polls'].includes(t);
      if (writeAdmin && !isAdmin()) return { data: null, error: err('new row violates row-level security policy for table "' + t + '"', '42501') };
      if (this.op === 'upsert' && t === 'terms_acceptance') {
        if (!uid() || this.payload.user_id !== uid()) return { data: null, error: err('new row violates row-level security policy for table "terms_acceptance"', '42501') };
        db.terms_acceptance = db.terms_acceptance.filter((x) => x.user_id !== uid()); db.terms_acceptance.push({ ...this.payload });
        save(); return this.finish(this.ret ? [{ ...this.payload }] : []);
      }
      if (this.op === 'upsert' && t === 'profiles') {
        if (!uid() || this.payload.user_id !== uid()) return { data: null, error: err('new row violates row-level security policy for table "profiles"', '42501') };
        let r = db.profiles.find((x) => x.user_id === uid());
        if (r) Object.assign(r, this.payload); else { r = { created_at: now(), ...this.payload }; db.profiles.push(r); }
        save(); return this.finish(this.ret ? [{ ...r }] : []);
      }
      if (this.op === 'insert') {
        const rows = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p) => ({ ...p }));
        const out = [];
        for (let row of rows) {
          if (t === 'workers') {
            if (!uid() || (row.user_id !== uid() && !isAdmin())) return { data: null, error: err('new row violates row-level security policy for table "workers"', '42501') };
            if (db.workers.some((w) => w.user_id === row.user_id)) return { data: null, error: err('duplicate key value violates unique constraint "workers_user_id_key"', '23505') };
            row = workerGuardInsert(row); const c = CHECKS.workers(row); if (c) return { data: null, error: c };
          } else if (t === 'worker_photos') {
            const w = db.workers.find((x) => x.id === row.worker_id);
            if (!w || (w.user_id !== uid() && !isAdmin())) return { data: null, error: err('new row violates row-level security policy for table "worker_photos"', '42501') };
            if (db.worker_photos.filter((p) => p.worker_id === row.worker_id).length >= 12) return { data: null, error: err('Limite de 12 fotos por profissional.', 'P0001') };
            row = { id: uuid(), created_at: new Date().toISOString(), sort_order: 0, ...row };
          } else if (t === 'reports') {
            if (!db.workers.some((w) => w.id === row.worker_id && w.status === 'approved')) return { data: null, error: err('new row violates row-level security policy for table "reports"', '42501') };
            if (!['golpe', 'perfil_falso', 'numero_errado', 'conteudo_improprio', 'outro'].includes(row.reason)) return { data: null, error: err('violates check constraint "reports_reason_check"', '23514') };
            row = { id: uuid(), status: 'open', admin_note: null, created_at: new Date().toISOString(), ...row };
          } else if (t === 'categories' || t === 'professions') {
            const dup = db[t].some((x) => (t === 'categories' ? x.slug === row.slug : x.category_id === row.category_id && x.name === row.name));
            if (dup) return { data: null, error: err('duplicate key value violates unique constraint', '23505') };
            row = { id: uuid(), ...row };
          } else if (t === 'reviews') {
            const w = workerOf(row.worker_id);
            if (!uid()) return { data: null, error: err('permission denied for table reviews', '42501') };
            if (!w || w.status !== 'approved') return { data: null, error: err('Profissional não encontrado.', 'P0001') };
            if (w.user_id === uid()) return { data: null, error: err('Você não pode avaliar o seu próprio perfil.', 'P0001') };
            if (!hasName(uid())) return { data: null, error: err('Informe seu nome antes de avaliar.', 'P0001') };
            if (db.reviews.some((r) => r.worker_id === row.worker_id && r.author_id === uid())) return { data: null, error: err('duplicate key value violates unique constraint "reviews_worker_id_author_id_key"', '23505') };
            row = { id: uuid(), created_at: now(), updated_at: now(), reply: null, reply_at: null, ...row, author_id: uid() };
            notify(w.user_id, 'review', `${person(uid()).name} avaliou você com ${row.rating} estrelas`, row.comment, `#/profissional/${w.id}?aba=avaliacoes`);
          } else if (t === 'posts') {
            const w = workerOf(row.worker_id);
            if (!w || w.user_id !== uid() || w.status !== 'approved') return { data: null, error: err('Só profissionais aprovados podem publicar.', 'P0001') };
            row = { id: uuid(), created_at: now(), photos: [], ...row, author_id: uid() };
            db.follows.filter((f) => f.worker_id === w.id).forEach((f) => notify(f.follower_id, 'post', `${w.full_name} fez uma nova publicação`, row.body, '#/post/' + row.id));
          } else if (t === 'post_likes') {
            if (db.post_likes.some((l) => l.post_id === row.post_id && l.user_id === uid())) return { data: null, error: err('duplicate key', '23505') };
            row = { ...row, user_id: uid(), created_at: now() };
            const p = db.posts.find((x) => x.id === row.post_id); notify(p?.author_id, 'like', `${person(uid()).name} curtiu sua publicação`, null, '#/post/' + row.post_id);
          } else if (t === 'post_comments') {
            if (!hasName(uid())) return { data: null, error: err('Informe seu nome antes de comentar.', 'P0001') };
            row = { id: uuid(), created_at: now(), ...row, author_id: uid() };
            const p = db.posts.find((x) => x.id === row.post_id); notify(p?.author_id, 'comment', `${person(uid()).name} comentou sua publicação`, row.body, '#/post/' + row.post_id);
          } else if (t === 'requests') {
            if (!uid()) return { data: null, error: err('permission denied for table requests', '42501') };
            if (!hasName(uid())) return { data: null, error: err('Informe seu nome antes de pedir.', 'P0001') };
            if ((row.title || '').trim().length < 5) return { data: null, error: err('violates check constraint "requests_title_check"', '23514') };
            if (db.requests.filter((r) => r.author_id === uid()).length >= 3) return { data: null, error: err('Limite de 3 pedidos por dia.', 'P0001') };
            row = { id: uuid(), body: null, ...row, status: 'open', author_id: uid(), created_at: now(), expires_at: new Date(Date.now() + 15 * 864e5).toISOString() };
            db.workers.filter((w) => w.status === 'approved' && w.category_id === row.category_id && w.user_id !== uid() && (w.community === row.community || (w.serves_communities || []).includes(row.community)))
              .forEach((w) => notify(w.user_id, 'request', 'Novo pedido: ' + row.title, null, '#/pedidos'));
          } else if (t === 'request_replies') {
            const w = workerOf(row.worker_id); const r = db.requests.find((x) => x.id === row.request_id);
            if (!w || w.user_id !== uid() || w.status !== 'approved') return { data: null, error: err('Só profissionais aprovados podem responder pedidos.', 'P0001') };
            if (!r || r.status !== 'open') return { data: null, error: err('Este pedido já foi encerrado.', 'P0001') };
            if (r.author_id === uid()) return { data: null, error: err('Você não pode responder ao seu próprio pedido.', 'P0001') };
            if (db.request_replies.some((x) => x.request_id === r.id && x.worker_id === w.id)) return { data: null, error: err('duplicate key', '23505') };
            row = { id: uuid(), ...row, author_id: uid(), created_at: now() };
            notify(r.author_id, 'request_reply', `${w.full_name} respondeu ao seu pedido`, row.body, '#/pedidos?meus=1');
          } else if (t === 'statuses') {
            const w = workerOf(row.worker_id);
            if (!w || w.user_id !== uid() || w.status !== 'approved') return { data: null, error: err('Só profissionais aprovados podem postar status.', 'P0001') };
            if (!(row.body || '').trim() && !row.photo) return { data: null, error: err('violates check constraint "statuses_check"', '23514') };
            row = { id: uuid(), body: '', photo: null, ...row, author_id: uid(), created_at: now(), expires_at: new Date(Date.now() + 864e5).toISOString() };
          } else if (t === 'mural_posts') {
            if (!uid()) return { data: null, error: err('permission denied for table mural_posts', '42501') };
            if (!hasName(uid())) return { data: null, error: err('Informe seu nome antes de publicar.', 'P0001') };
            if (!['aviso', 'vaga', 'venda', 'doacao', 'evento'].includes(row.kind)) return { data: null, error: err('violates check constraint "mural_posts_kind_check"', '23514') };
            row = { id: uuid(), photo: null, ...row, body: (row.body || '').trim(), author_id: uid(), created_at: now() };
          } else if (t === 'poll_votes') {
            if (!uid()) return { data: null, error: err('permission denied for table poll_votes', '42501') };
            if (!hasName(uid())) return { data: null, error: err('Informe seu nome antes de votar.', 'P0001') };
            const pl = db.polls.find((x) => x.id === row.poll_id);
            if (!pl || pl.closed || (pl.closes_at && new Date(pl.closes_at) <= new Date())) return { data: null, error: err('Esta enquete já foi encerrada.', 'P0001') };
            if (!pl.options.some((o) => o.id === row.option_id)) return { data: null, error: err('Opção inválida.', 'P0001') };
            if (db.poll_votes.some((v) => v.poll_id === row.poll_id && v.user_id === uid())) return { data: null, error: err('duplicate key value violates unique constraint "poll_votes_pkey"', '23505') };
            row = { poll_id: row.poll_id, option_id: row.option_id, user_id: uid(), created_at: now() };
          } else if (t === 'mural_likes') {
            if (db.mural_likes.some((l) => l.post_id === row.post_id && l.user_id === uid())) return { data: null, error: err('duplicate key', '23505') };
            row = { ...row, user_id: uid(), created_at: now() };
          } else if (t === 'mural_comments') {
            if (!hasName(uid())) return { data: null, error: err('Informe seu nome antes de comentar.', 'P0001') };
            row = { id: uuid(), created_at: now(), ...row, author_id: uid() };
            const m = db.mural_posts.find((x) => x.id === row.post_id); notify(m?.author_id, 'comment', `${person(uid()).name} comentou no seu aviso`, row.body, '#/mural');
          } else if (t === 'follows') {
            const w = workerOf(row.worker_id);
            if (!w || w.user_id === uid()) return { data: null, error: err('new row violates row-level security policy for table "follows"', '42501') };
            if (db.follows.some((f) => f.worker_id === row.worker_id && f.follower_id === uid())) return { data: null, error: err('duplicate key', '23505') };
            row = { ...row, follower_id: uid(), created_at: now() };
            notify(w.user_id, 'follow', `${person(uid()).name} começou a seguir você`, null, '#/minha-conta');
          } else if (t === 'messages') {
            const c = db.conversations.find((x) => x.id === row.conversation_id);
            if (!isParticipant(c)) return { data: null, error: err('Conversa não encontrada.', '42501') };
            row = { id: uuid(), created_at: now(), read_at: null, ...row, sender_id: uid() };
            const to = row.sender_id === c.client_id ? workerOf(c.worker_id).user_id : c.client_id;
            notify(to, 'message', `Nova mensagem de ${person(uid()).name}`, row.body, '#/mensagens/' + c.id);
          } else return { data: null, error: err('permission denied for table ' + t, '42501') };
          db[t].push(row); out.push({ ...row });
        }
        save();
        return this.finish(this.ret ? out : []);
      }
      // update / delete
      const mine = this.visible(db[t]).filter((r) => this.f.every((fn) => fn(r)));
      const can = (r) => {
        if (t === 'workers') return r.user_id === uid() || isAdmin();
        if (t === 'reports') return isAdmin();
        if (t === 'worker_photos') return db.workers.some((w) => w.id === r.worker_id && (w.user_id === uid() || isAdmin()));
        if (t === 'reviews') return r.author_id === uid() || (this.op === 'update' && workerOf(r.worker_id)?.user_id === uid()) || isAdmin();
        if (['posts', 'post_comments', 'requests', 'request_replies', 'statuses', 'mural_posts', 'mural_comments', 'mural_likes'].includes(t)) return true;   // visible() já filtrou
        if (['post_likes', 'follows', 'notifications'].includes(t)) return true;
        if (t === 'poll_votes') return false;
        return writeAdmin;
      };
      const targets = mine.filter(can);
      if (this.op === 'update') {
        const out = targets.map((r) => {
          let n = t === 'workers' ? workerGuardUpdate(r, this.payload) : { ...r, ...this.payload };
          if (t === 'workers' && 'vip_until' in this.payload && !isAdmin()) n.vip_until = r.vip_until;
          if (t === 'reviews' && r.author_id !== uid() && !isAdmin()) { n.rating = r.rating; n.comment = r.comment; if (n.reply !== r.reply) notify(r.author_id, 'review_reply', `${person(uid()).name} respondeu sua avaliação`, n.reply, `#/profissional/${r.worker_id}?aba=avaliacoes`); }
          if (t === 'reviews' && r.author_id === uid()) n.reply = r.reply;
          if (t === 'workers') { const c = CHECKS.workers(n); if (c) throw c; }
          if (t === 'polls') { n.question = r.question; n.community = r.community; n.options = r.options; }
          Object.assign(r, n); return { ...r };
        });
        save(); return this.finish(this.ret ? out : []);
      }
      if (this.op === 'delete') {
        const ids = new Set(targets.map((r) => r.id ?? r.user_id));
        const gone = new Set(targets);
        db[t] = db[t].filter((r) => !gone.has(r));
        if (t === 'workers') { db.worker_photos = db.worker_photos.filter((p) => !ids.has(p.worker_id)); }
        if (t === 'polls') db.poll_votes = db.poll_votes.filter((v) => !ids.has(v.poll_id));
        save(); return this.finish([]);
      }
    }
  }

  // ---------- auth ----------
  const auth = {
    async getSession() { await delay(); return { data: { session }, error: null }; },
    onAuthStateChange(cb) { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    async signUp({ email, password }) {
      await delay();
      if (db.users.some((u) => u.email === email)) return { data: {}, error: err('User already registered') };
      if (password.length < 6) return { data: {}, error: err('Password should be at least 6 characters') };
      const u = { id: uuid(), email, password }; db.users.push(u);
      if (cfg.confirmEmail) { u.unconfirmed = true; u.code = '123456'; save(); window.__sentCodes = (window.__sentCodes || 0) + 1; return { data: { user: { id: u.id, email }, session: null }, error: null }; }
      save();
      const s = { user: { id: u.id, email } }; setSession(s, 'SIGNED_IN'); return { data: { user: s.user, session: s }, error: null };
    },
    async signInWithPassword({ email, password }) {
      await delay();
      const u = db.users.find((x) => x.email === email && x.password === password);
      if (!u) return { data: {}, error: err('Invalid login credentials') };
      if (u.unconfirmed) return { data: {}, error: err('Email not confirmed', 'email_not_confirmed') };
      const s = { user: { id: u.id, email } }; setSession(s, 'SIGNED_IN'); return { data: { session: s, user: s.user }, error: null };
    },
    async verifyOtp({ email, token, type }) {
      await delay();
      const u = db.users.find((x) => x.email === email);
      if (!u || type !== 'signup' || !u.code || u.code !== token) return { data: {}, error: err('Token has expired or is invalid', 'otp_expired') };
      u.unconfirmed = false; u.code = null; save();
      const s = { user: { id: u.id, email } }; setSession(s, 'SIGNED_IN'); return { data: { session: s, user: s.user }, error: null };
    },
    async resend({ email }) {
      await delay(); const u = db.users.find((x) => x.email === email);
      if (!u) return { data: {}, error: err('User not found') };
      u.code = '654321'; save(); window.__sentCodes = (window.__sentCodes || 0) + 1; return { data: {}, error: null };
    },
    async signOut() { setSession(null, 'SIGNED_OUT'); return { error: null }; },
    async resetPasswordForEmail(email) { await delay(); window.__resetRequested = email; return { data: {}, error: null }; },
    mfa: {
      async listFactors() { return { data: { totp: [], all: [] }, error: null }; },
      async enroll() { return { data: { id: 'f1', totp: { qr_code: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', secret: 'ABC', uri: 'otpauth://x' } }, error: null }; },
      async challengeAndVerify() { return { data: {}, error: null }; },
      async unenroll() { return { data: {}, error: null }; },
    },
    async updateUser({ password }) { await delay(); const u = db.users.find((x) => x.id === uid()); if (!u) return { error: err('not authenticated') }; u.password = password; save(); return { data: {}, error: null }; },
  };

  // ---------- storage ----------
  const storage = {
    from() {
      return {
        async upload(path, blob) {
          await delay();
          if (cfg.failUpload) return { data: null, error: err('upload failed') };
          const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
          db.files[path] = data; save(); return { data: { path }, error: null };
        },
        getPublicUrl(path) { return { data: { publicUrl: db.files[path] || 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } }; },
        async remove(paths) { paths.forEach((p) => delete db.files[p]); save(); return { data: [], error: null }; },
        async createSignedUrl() { return { data: { signedUrl: '#' }, error: null }; },
        async list(folder) { return { data: Object.keys(db.files).filter((k) => k.startsWith(folder + '/')).map((k) => ({ name: k.slice(folder.length + 1) })), error: null }; },
      };
    },
  };

  window.__mockDb = () => db;
  window.__newLogin = () => { session = { ...session, wa: false }; localStorage.setItem(SKEY, JSON.stringify(session)); };
  window.supabase = {
    createClient() {
      return {
        from: (t) => new Q(t),
        rpc: (name, args) => delay().then(() => { try { return { data: rpcs[name](args ?? {}), error: null }; } catch (e) { return { data: null, error: e }; } }),
        auth, storage,
        channel() { const ch = { on() { return ch; }, subscribe() { return ch; } }; return ch; },
        removeChannel() {},
        functions: {
          async invoke(name, { body } = {}) {
            await delay(); window.__invoked = { name, body };
            if (name === 'adm-email') {
              if (!db.admins.some((x) => x.user_id === uid())) return { data: null, error: { message: 'non-2xx', context: { json: async () => ({ error: 'Acesso negado.' }) } } };
              window.__codeChannel = 'email'; window.__waCode = '654321'; window.__emailSends = (window.__emailSends || 0) + 1;
              const em = session.user.email; return { data: { ok: true, sent_to: em.slice(0, 2) + '•••••@' + em.split('@')[1] }, error: null };
            }
            if (name === 'adm-whatsapp') {
              window.__codeChannel = 'whatsapp';
              const fail = (m) => ({ data: null, error: { message: 'non-2xx', context: { json: async () => ({ error: m }) } } });
              const a = db.admins.find((x) => x.user_id === uid()); if (!a) return fail('Acesso negado.');
              let masked = a.whatsapp;
              if (body?.phone) { const d = body.phone.replace(/\D/g, ''); if (d.length < 10) return fail('Número inválido. Use DDD + número, ex.: (93) 99123-4567.'); masked = `+55 (${d.slice(-11, -9)}) •••••-${d.slice(-4)}`; window.__waPhone = masked; }
              if (!masked) return fail('Nenhum WhatsApp cadastrado para as 2 etapas.');
              window.__waCode = '123456'; window.__waSends = (window.__waSends || 0) + 1;
              return { data: { ok: true, sent_to: masked }, error: null };
            }
            if (cfg.vipNotConfigured) return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { json: async () => ({ error: 'O pagamento online ainda não foi configurado. Fale com o administrador.' }) } } };
            return { data: { url: body.return_url + '#/vip?pagamento=pendente', id: uuid() }, error: null };
          },
        },
      };
    },
  };
})();
