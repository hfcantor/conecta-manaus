// Camada de acesso a dados (Supabase). Toda tela usa estas funções.
import { sb } from './supabase.js';
import { uid } from './utils.js';

const BUCKET = 'worker-photos';

function check({ data, error }) {
  if (error) throw error;
  return data;
}

// ------------------------------------------------------------------
// Catálogo
// ------------------------------------------------------------------
let catalogCache = null;
export function clearCatalogCache() { catalogCache = null; }

/** Categorias com suas profissões: [{id, slug, name, icon, professions:[...]}] */
export async function getCatalog({ force = false } = {}) {
  if (catalogCache && !force) return catalogCache;
  const [cats, profs] = await Promise.all([
    sb.from('categories').select('*').order('sort_order').order('name'),
    sb.from('professions').select('*').order('sort_order').order('name'),
  ]);
  const categories = check(cats), professions = check(profs);
  catalogCache = categories.map((c) => ({ ...c, professions: professions.filter((p) => p.category_id === c.id) }));
  return catalogCache;
}

export function photoUrl(path) {
  if (!path) return null;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// ------------------------------------------------------------------
// Pesquisa pública (sem login)
// ------------------------------------------------------------------
export async function searchWorkers({ terms, category, community, profession, service, limit = 24, offset = 0, sort = 'relevance', featured = null } = {}) {
  const args = {
    p_terms: terms?.length ? terms : null,
    p_category: category || null,
    p_community: community || null,
    p_profession: profession || null,
    p_service: service || null,
    p_limit: limit,
    p_offset: offset,
    p_sort: sort,
    p_featured: featured,
  };
  return check(await sb.rpc('search_workers', args)) ?? [];
}

export async function getPublicWorker(id) {
  return check(await sb.from('workers_public').select('*').eq('id', id).maybeSingle());
}

// ------------------------------------------------------------------
// Estatísticas e denúncias (qualquer visitante)
// ------------------------------------------------------------------
export function trackEvent(type, { worker = null, community = null, term = null } = {}) {
  try {
    Promise.resolve(sb.rpc('track_event', { p_type: type, p_worker: worker, p_community: community, p_term: term })).catch(() => {});
  } catch { /* estatística nunca deve quebrar o app */ }
}

export async function reportWorker({ workerId, reason, details, contact }) {
  const { error } = await sb.from('reports').insert({
    worker_id: workerId, reason, details: details || null, contact: contact || null,
  });
  if (error) throw error;
}

// ------------------------------------------------------------------
// Autenticação
// ------------------------------------------------------------------
export async function getSession() {
  const { data } = await sb.auth.getSession();
  return data?.session ?? null;
}
export async function signUp(email, password, captchaToken) {
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname, captchaToken } });
  if (error) throw error;
  // Se "Confirm email" estiver ligado no Supabase, não há sessão até o usuário confirmar.
  return { session: data.session, user: data.user, needsConfirmation: !data.session };
}
export async function signIn(email, password, captchaToken) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password, options: { captchaToken } });
  if (error) throw error;
  return data.session;
}
/** Confirma o e-mail com o código de 6 dígitos enviado no cadastro. Devolve a sessão. */
export async function verifySignupCode(email, token) {
  const { data, error } = await sb.auth.verifyOtp({ email, token: String(token).replace(/\D/g, ''), type: 'signup' });
  if (error) throw error;
  return data.session;
}
/** Envia um novo código de confirmação. */
export async function resendSignupCode(email, captchaToken) {
  const { error } = await sb.auth.resend({ type: 'signup', email, options: { captchaToken } });
  if (error) throw error;
}
export async function signOut() { await sb.auth.signOut(); }
export async function sendPasswordReset(email, captchaToken) {
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname, captchaToken });
  if (error) throw error;
}
export async function updatePassword(password) {
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
}
export function onAuthChange(cb) {
  return sb.auth.onAuthStateChange((event, session) => cb(event, session));
}
export async function isAdmin(userId) {
  if (!userId) return false;
  const { data, error } = await sb.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (error) return false;
  return !!data;
}

// ------------------------------------------------------------------
// Cadastro do trabalhador (dono)
// ------------------------------------------------------------------
export async function getMyWorker(userId) {
  return check(await sb.from('workers').select('*').eq('user_id', userId).maybeSingle());
}
/** Para dono/admin: dados completos (qualquer status) + galeria com ids. */
export async function getWorkerFull(id) {
  const w = check(await sb.from('workers').select('*').eq('id', id).maybeSingle());
  if (!w) return null;
  const photos = check(await sb.from('worker_photos').select('*').eq('worker_id', id).order('sort_order').order('created_at'));
  return { ...w, photos };
}
export async function getMyStats() {
  try { return check(await sb.rpc('my_stats')); } catch { return null; }
}

async function uploadBlob(userId, blob, prefix) {
  const path = `${userId}/${prefix}-${uid()}.jpg`;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
  if (error) throw error;
  return path;
}
async function removePaths(paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return;
  try { await sb.storage.from(BUCKET).remove(list); } catch { /* limpeza best-effort */ }
}

/**
 * Cria ou atualiza o cadastro, enviando fotos.
 * @returns {{worker, warnings:string[]}}
 */
export async function saveWorker({ existing, ownerId, fields, avatarBlob, newPhotos = [], removePhotoIds = [], currentPhotos = [] }) {
  const warnings = [];
  let photo_path = existing?.photo_path ?? null;
  let uploadedAvatar = null;
  if (avatarBlob) {
    uploadedAvatar = await uploadBlob(ownerId, avatarBlob, 'avatar');
    photo_path = uploadedAvatar;
  }
  let worker;
  try {
    const row = { ...fields, photo_path };
    if (existing) {
      worker = check(await sb.from('workers').update(row).eq('id', existing.id).select().single());
    } else {
      worker = check(await sb.from('workers').insert({ ...row, user_id: ownerId }).select().single());
    }
  } catch (e) {
    await removePaths([uploadedAvatar]);
    throw e;
  }
  if (uploadedAvatar && existing?.photo_path && existing.photo_path !== uploadedAvatar) await removePaths([existing.photo_path]);

  if (removePhotoIds.length) {
    const gone = currentPhotos.filter((p) => removePhotoIds.includes(p.id));
    const { error } = await sb.from('worker_photos').delete().in('id', removePhotoIds);
    if (error) warnings.push('Não foi possível remover algumas fotos.');
    else await removePaths(gone.map((p) => p.path));
  }
  let order = currentPhotos.filter((p) => !removePhotoIds.includes(p.id)).reduce((m, p) => Math.max(m, p.sort_order ?? 0), 0);
  for (const blob of newPhotos) {
    try {
      const path = await uploadBlob(ownerId, blob, 'g');
      const { error } = await sb.from('worker_photos').insert({ worker_id: worker.id, path, sort_order: ++order });
      if (error) { await removePaths([path]); throw error; }
    } catch (e) {
      warnings.push(/12 fotos/i.test(e?.message ?? '') ? 'Limite de 12 fotos atingido.' : 'Uma das fotos de trabalho não foi enviada.');
    }
  }
  return { worker, warnings };
}

export async function deleteWorker(worker) {
  const photos = check(await sb.from('worker_photos').select('path').eq('worker_id', worker.id));
  const { error } = await sb.from('workers').delete().eq('id', worker.id);
  if (error) throw error;
  await removePaths([worker.photo_path, ...photos.map((p) => p.path)]);
}

/** Exclui a conta inteira: fotos, cadastro e o próprio usuário (exigência da Google Play / LGPD). */
export async function deleteAccount(worker) {
  if (worker) await deleteWorker(worker);          // apaga arquivos do Storage e o cadastro
  try {                                             // fotos das publicações
    const uidNow = (await sb.auth.getSession())?.data?.session?.user?.id;
    if (uidNow) await removeAllMyFiles(uidNow);
  } catch { /* best-effort */ }
  const { error } = await sb.rpc('delete_my_account');
  if (error) throw error;
  try { await sb.auth.signOut(); } catch { /* a sessão já não existe mais */ }
}

// ------------------------------------------------------------------
// Administração (RLS só permite para quem está na tabela admins)
// ------------------------------------------------------------------
export async function adminListWorkers({ status = null, q = '', limit = 100 } = {}) {
  let query = sb.from('workers').select('*').order('created_at', { ascending: false }).limit(limit);
  if (status) query = query.eq('status', status);
  if (q?.trim()) {
    const safe = q.trim().replace(/[%,()*]/g, ' ');
    query = query.or(`full_name.ilike.%${safe}%,profession.ilike.%${safe}%`);
  }
  return check(await query);
}
export async function adminSetStatus(id, status, reason = null) {
  return check(await sb.from('workers').update({ status, rejection_reason: status === 'rejected' ? reason : null }).eq('id', id).select().single());
}
export async function adminSetFeatured(id, featured) {
  return check(await sb.from('workers').update({ featured }).eq('id', id).select().single());
}
export async function adminStats() { return check(await sb.rpc('admin_stats')); }

export async function adminListReports({ status = null } = {}) {
  let q = sb.from('reports').select('*').order('created_at', { ascending: false }).limit(200);
  if (status) q = q.eq('status', status);
  const reports = check(await q);
  const ids = [...new Set(reports.map((r) => r.worker_id))];
  let workers = [];
  if (ids.length) workers = check(await sb.from('workers').select('id,full_name,profession,status,whatsapp').in('id', ids));
  const map = Object.fromEntries(workers.map((w) => [w.id, w]));
  return reports.map((r) => ({ ...r, worker: map[r.worker_id] ?? null }));
}
export async function adminUpdateReport(id, status, admin_note = null) {
  return check(await sb.from('reports').update({ status, admin_note }).eq('id', id).select().single());
}

export async function adminSaveCategory(cat) {
  const { id, ...rest } = cat;
  clearCatalogCache();
  if (id) return check(await sb.from('categories').update(rest).eq('id', id).select().single());
  return check(await sb.from('categories').insert(rest).select().single());
}
export async function adminDeleteCategory(id) {
  clearCatalogCache();
  const { error } = await sb.from('categories').delete().eq('id', id);
  if (error) throw error;
}
export async function adminSaveProfession(p) {
  const { id, ...rest } = p;
  clearCatalogCache();
  if (id) return check(await sb.from('professions').update(rest).eq('id', id).select().single());
  return check(await sb.from('professions').insert(rest).select().single());
}
export async function adminDeleteProfession(id) {
  clearCatalogCache();
  const { error } = await sb.from('professions').delete().eq('id', id);
  if (error) throw error;
}

// ------------------------------------------------------------------
// v2 — Perfil de cliente (nome)
// ------------------------------------------------------------------
export async function getMyProfile(userId) {
  return check(await sb.from('profiles').select('*').eq('user_id', userId).maybeSingle());
}
export async function saveMyProfile(userId, displayName) {
  return check(await sb.from('profiles').upsert({ user_id: userId, display_name: displayName.trim(), updated_at: new Date().toISOString() }).select().single());
}

// ------------------------------------------------------------------
// v2 — Avaliações
// ------------------------------------------------------------------
export async function listReviews(workerId, { limit = 50 } = {}) {
  return check(await sb.from('reviews_public').select('*').eq('worker_id', workerId).order('created_at', { ascending: false }).limit(limit));
}
export async function saveReview({ id, workerId, rating, comment }) {
  if (id) return check(await sb.from('reviews').update({ rating, comment: comment || null }).eq('id', id).select().single());
  return check(await sb.from('reviews').insert({ worker_id: workerId, rating, comment: comment || null }).select().single());
}
export async function replyReview(id, reply) {
  return check(await sb.from('reviews').update({ reply: reply || null }).eq('id', id).select().single());
}
export async function deleteReview(id) {
  const { error } = await sb.from('reviews').delete().eq('id', id);
  if (error) throw error;
}

// ------------------------------------------------------------------
// v2 — Seguir
// ------------------------------------------------------------------
export async function isFollowing(workerId) {
  return !!check(await sb.from('follows').select('worker_id').eq('worker_id', workerId).maybeSingle());
}
export async function myFollowing() {
  return (check(await sb.from('follows').select('worker_id')) ?? []).map((r) => r.worker_id);
}
export async function setFollow(workerId, on) {
  if (on) {
    const { error } = await sb.from('follows').insert({ worker_id: workerId });
    if (error && error.code !== '23505') throw error;
  } else {
    const { error } = await sb.from('follows').delete().eq('worker_id', workerId);
    if (error) throw error;
  }
}

// ------------------------------------------------------------------
// v2 — Feed
// ------------------------------------------------------------------
/**
 * Linha do tempo. sort: 'recentes' | 'vistos' | 'antigos'.
 * Publicações recentes de profissionais VIP (7 dias) vêm sempre primeiro (vipFirst).
 */
export async function listPosts({ workerIds = null, workerId = null, before = null, limit = 15, sort = 'recentes', offset = 0, vipFirst = false, seed = '' } = {}) {
  if (sort === 'aleatorias') {
    if (workerIds && !workerIds.length) return [];
    return check(await sb.rpc('feed_random', { p_seed: seed, p_limit: limit, p_offset: offset, p_workers: workerIds ?? null })) ?? [];
  }
  let q = sb.from('posts_public').select('*');
  if (vipFirst) q = q.order('vip_boost', { ascending: false });
  if (sort === 'vistos') q = q.order('views_count', { ascending: false }).order('created_at', { ascending: false });
  else if (sort === 'antigos') q = q.order('created_at', { ascending: true });
  else q = q.order('created_at', { ascending: false });
  if (workerId) q = q.eq('worker_id', workerId);
  if (workerIds) { if (!workerIds.length) return []; q = q.in('worker_id', workerIds); }
  if (before) q = q.lt('created_at', before);
  q = offset ? q.range(offset, offset + limit - 1) : q.limit(limit);
  return check(await q) ?? [];
}

/** Conta visualização (1x por publicação por sessão do navegador). */
const viewedNow = new Set();
export function viewPosts(ids) {
  let seen = [];
  try { seen = JSON.parse(sessionStorage.getItem('pc.viewed') || '[]'); } catch { /* ok */ }
  const fresh = ids.filter((id) => !seen.includes(id) && !viewedNow.has(id)).slice(0, 30);
  if (!fresh.length) return;
  fresh.forEach((id) => viewedNow.add(id));
  try { sessionStorage.setItem('pc.viewed', JSON.stringify(seen.concat(fresh).slice(-500))); } catch { /* ok */ }
  try { Promise.resolve(sb.rpc('view_posts', { p_ids: fresh })).catch(() => {}); } catch { /* nunca quebra a tela */ }
}
/** Publicações com vídeo (tela #/videos): VIPs recentes primeiro, depois as mais novas. */
export async function listVideoPosts({ offset = 0, limit = 8 } = {}) {
  const q = sb.from('posts_public').select('*').not('video_ref', 'is', null)
    .order('vip_boost', { ascending: false }).order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);
  return check(await q) ?? [];
}
export async function getPost(id) {
  return check(await sb.from('posts_public').select('*').eq('id', id).maybeSingle());
}
export async function createPost({ ownerId, workerId, body, blobs = [], video = null }) {
  const paths = [];
  try {
    for (const b of blobs.slice(0, 4)) paths.push(await uploadBlob(ownerId, b, 'post'));
    return check(await sb.from('posts').insert({ worker_id: workerId, body: body.trim(), photos: paths, video_provider: video?.provider ?? null, video_ref: video?.ref ?? null }).select().single());
  } catch (e) { await removePaths(paths); throw e; }
}
export async function deletePost(post) {
  const { error } = await sb.from('posts').delete().eq('id', post.id);
  if (error) throw error;
  await removePaths(post.photos ?? []);
}
export async function setLike(postId, on) {
  if (on) {
    const { error } = await sb.from('post_likes').insert({ post_id: postId });
    if (error && error.code !== '23505') throw error;
  } else {
    const { error } = await sb.from('post_likes').delete().eq('post_id', postId);
    if (error) throw error;
  }
}
export async function listComments(postId) {
  return check(await sb.from('post_comments_public').select('*').eq('post_id', postId).order('created_at').limit(200)) ?? [];
}
export async function addComment(postId, body) {
  return check(await sb.from('post_comments').insert({ post_id: postId, body: body.trim() }).select().single());
}
export async function deleteComment(id) {
  const { error } = await sb.from('post_comments').delete().eq('id', id);
  if (error) throw error;
}

// ------------------------------------------------------------------
// v2 — Chat
// ------------------------------------------------------------------
export async function startConversation(workerId) { return check(await sb.rpc('start_conversation', { p_worker: workerId })); }
export async function myConversations() { return check(await sb.rpc('my_conversations')) ?? []; }
export async function conversationInfo(id) {
  const rows = check(await sb.rpc('conversation_info', { p_conv: id })) ?? [];
  return rows[0] ?? null;
}
export async function listMessages(convId, { limit = 200 } = {}) {
  const rows = check(await sb.from('messages').select('*').eq('conversation_id', convId).order('created_at', { ascending: false }).limit(limit)) ?? [];
  return rows.reverse();
}
export async function sendMessage(convId, body) {
  return check(await sb.from('messages').insert({ conversation_id: convId, body: body.trim() }).select().single());
}
export async function markConversationRead(id) { try { await sb.rpc('mark_conversation_read', { p_conv: id }); } catch { /* ok */ } }

/** Escuta mensagens novas de uma conversa (tempo real). Retorna função para parar. */
export function watchConversation(convId, onInsert) {
  try {
    const ch = sb.channel('conv-' + convId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` }, (p) => onInsert(p.new))
      .subscribe();
    return () => { try { sb.removeChannel(ch); } catch { /* ok */ } };
  } catch { return () => {}; }   // sem tempo real: a tela usa a busca periódica
}

// ------------------------------------------------------------------
// v2 — Notificações
// ------------------------------------------------------------------
export async function myBadges() {
  try { return check(await sb.rpc('my_badges')) ?? { notifications: 0, messages: 0 }; } catch { return { notifications: 0, messages: 0 }; }
}
export async function listNotifications({ limit = 60 } = {}) {
  return check(await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(limit)) ?? [];
}
export async function markNotificationsRead() { try { await sb.rpc('mark_notifications_read'); } catch { /* ok */ } }
export async function clearNotifications() {
  const { error } = await sb.from('notifications').delete().not('read_at', 'is', null);
  if (error) throw error;
}
/** Avisa quando chega notificação nova para o usuário (tempo real). */
export function watchNotifications(userId, onInsert) {
  try {
    const ch = sb.channel('notif-' + userId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, (p) => onInsert(p.new))
      .subscribe();
    return () => { try { sb.removeChannel(ch); } catch { /* ok */ } };
  } catch { return () => {}; }
}
export async function savePushSubscription(sub) {
  const j = sub.toJSON();
  const { error } = await sb.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}
export async function removePushSubscription(endpoint) {
  try { await sb.rpc('remove_push_subscription', { p_endpoint: endpoint }); } catch { /* ok */ }
}

// ------------------------------------------------------------------
// v2 — VIP
// ------------------------------------------------------------------
export async function vipPlans() {
  return check(await sb.from('vip_plans').select('*').eq('active', true).order('price')) ?? [];
}
export async function myVipPayments() {
  return check(await sb.from('vip_payments').select('*').order('created_at', { ascending: false }).limit(20)) ?? [];
}
/** Pede ao servidor um link de pagamento do Mercado Pago. */
export async function vipCheckout(plan) {
  const returnUrl = location.origin + location.pathname;
  const { data, error } = await sb.functions.invoke('vip-checkout', { body: { plan, return_url: returnUrl } });
  if (error) {
    let msg = 'Não foi possível iniciar o pagamento. Tente de novo.';
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch { /* ok */ }
    const e = new Error(msg); e.code = 'P0001'; throw e;
  }
  if (!data?.url) throw Object.assign(new Error('Resposta inválida do pagamento.'), { code: 'P0001' });
  return data;
}
export async function adminVipStats() { return check(await sb.rpc('admin_vip_stats')); }
export async function adminSetVip(id, days) {
  const until = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
  return check(await sb.from('workers').update({ vip_until: until }).eq('id', id).select().single());
}

/** Apaga TODOS os arquivos da pasta do usuário (fotos de posts etc.). */
export async function removeAllMyFiles(userId) {
  try {
    const { data } = await sb.storage.from(BUCKET).list(userId, { limit: 1000 });
    await removePaths((data ?? []).map((f) => `${userId}/${f.name}`));
  } catch { /* best-effort */ }
}

// ------------------------------------------------------------------
// v3 — Termos de Uso, denúncia de conteúdo, bloqueio (exigências da Play Store)
// ------------------------------------------------------------------
export const TERMS_VERSION = '2026-11';
export async function myStanding() {
  try { return check(await sb.rpc('my_standing')) ?? {}; } catch { return {}; }
}
export async function acceptTerms(userId) {
  return check(await sb.from('terms_acceptance').upsert({ user_id: userId, version: TERMS_VERSION, accepted_at: new Date().toISOString() }).select().single());
}
export async function reportContent(type, id, reason, details) {
  const { error } = await sb.rpc('report_content', { p_type: type, p_id: id, p_reason: reason, p_details: details || null });
  if (error) throw error;
}
export async function blockAuthor(type, id) {
  const { error } = await sb.rpc('block_author', { p_type: type, p_id: id });
  if (error) throw error;
}
export async function myBlocks() { return check(await sb.rpc('my_blocks')) ?? []; }
export async function unblock(userId) {
  const { error } = await sb.rpc('unblock', { p_user: userId });
  if (error) throw error;
}
export async function adminContentReports(status = 'open') {
  return check(await sb.rpc('admin_content_reports', { p_status: status || null })) ?? [];
}
export async function adminSetContentReport(id, status) {
  return check(await sb.from('content_reports').update({ status }).eq('id', id).select().single());
}
export async function adminBanFromReport(id, ban, reason) {
  const { error } = await sb.rpc('admin_ban_from_report', { p_report: id, p_ban: ban, p_reason: reason || null });
  if (error) throw error;
}
export async function adminDeleteContent(type, id) {
  const table = { post: 'posts', comment: 'post_comments', review: 'reviews', request: 'requests', status: 'statuses', mural: 'mural_posts', mural_comment: 'mural_comments' }[type];
  if (!table) throw Object.assign(new Error('Este tipo de conteúdo não pode ser apagado daqui.'), { code: 'P0001' });
  const { error } = await sb.from(table).delete().eq('id', id);
  if (error) throw error;
}

// ------------------------------------------------------------------
// App administrativo
// ------------------------------------------------------------------
export async function adminOverview() { return check(await sb.rpc('admin_overview')); }
export async function adminVipWorkers() { return check(await sb.rpc('admin_vip_workers')) ?? []; }
export async function adminAllVipPlans() { return check(await sb.from('vip_plans').select('*').order('price')) ?? []; }
export async function adminSaveVipPlan(code, patch) {
  return check(await sb.from('vip_plans').update(patch).eq('code', code).select().single());
}
export async function adminBroadcast({ title, body, link, audience }) {
  return check(await sb.rpc('admin_broadcast', { p_title: title, p_body: body, p_link: link || null, p_audience: audience || 'todos' }));
}

// ------------------------------------------------------------------
// Segurança do administrador (2 etapas, registros, backups)
// ------------------------------------------------------------------
export async function adminSecurityStatus() { try { return check(await sb.rpc('admin_security_status')); } catch { return null; } }
export async function adminTouch() { try { return check(await sb.rpc('admin_touch', { p_agent: navigator.userAgent })); } catch { return null; } }
export async function adminRequireMfa() { const { error } = await sb.rpc('admin_require_mfa'); if (error) throw error; }
// 2 etapas pelo WhatsApp: o servidor manda o código; o banco confere
export async function waSendCode(phone = null) {
  const { data, error } = await sb.functions.invoke('adm-whatsapp', { body: phone ? { phone } : {} });
  if (error) { let msg = 'Não foi possível mandar o código pelo WhatsApp.'; try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch { /* ok */ } throw Object.assign(new Error(msg), { code: 'P0001' }); }
  return data;
}
export async function emailSendCode() {
  const { data, error } = await sb.functions.invoke('adm-email', { body: {} });
  if (error) { let msg = 'Não foi possível mandar o código por e-mail.'; try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch { /* ok */ } throw Object.assign(new Error(msg), { code: 'P0001' }); }
  return data;
}
export async function waVerify(code) {
  const r = check(await sb.rpc('admin_wa_verify', { p_code: String(code).replace(/\D/g, '') }));
  if (!r?.ok) throw Object.assign(new Error(r?.msg || 'Código errado.'), { code: 'P0001' });
  return r;
}
export async function adminSecurityLog() { return check(await sb.rpc('admin_security_log', { p_limit: 100 })); }
export async function mfaVerifiedFactor() {
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) throw error;
  return (data?.totp ?? []).find((f) => f.status === 'verified') ?? null;
}
export async function mfaEnroll() {
  // remove tentativas antigas não confirmadas para não acumular
  try { const { data } = await sb.auth.mfa.listFactors(); for (const f of (data?.all ?? [])) if (f.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: f.id }); } catch { /* ok */ }
  const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Conecta Manaus Admin ' + new Date().toISOString().slice(0, 10) });
  if (error) throw error;
  return data;   // { id, totp: { qr_code, secret, uri } }
}
export async function mfaVerify(factorId, code) {
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: String(code).replace(/\D/g, '') });
  if (error) throw error;
}
export async function listBackups() {
  const { data, error } = await sb.storage.from('backups').list('', { limit: 60, sortBy: { column: 'created_at', order: 'desc' } });
  if (error) throw error;
  return data ?? [];
}
export async function backupDownloadUrl(name) {
  const { data, error } = await sb.storage.from('backups').createSignedUrl(name, 120, { download: true });
  if (error) throw error;
  return data.signedUrl;
}
export async function runBackupNow() {
  const { data, error } = await sb.functions.invoke('backup-diario', { body: {} });
  if (error) { let msg = 'Não foi possível fazer o backup.'; try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch { /* ok */ } throw Object.assign(new Error(msg), { code: 'P0001' }); }
  return data;
}

// ---------- Indicações ----------
export async function myReferrals() { return check(await sb.rpc('my_referrals')); }
export async function claimReferral(code) { return check(await sb.rpc('claim_referral', { p_code: code })); }


// ------------------------------------------------------------------
// Interação — pedidos, status de 24 h, mural da comunidade, conquistas
// ------------------------------------------------------------------
export async function listRequests({ mine = false, limit = 40 } = {}) {
  let q = sb.from('requests_public').select('*').order('created_at', { ascending: false }).limit(limit);
  q = mine ? q.eq('is_mine', true) : q.eq('status', 'open').eq('is_mine', false);
  return check(await q) ?? [];
}
export async function createRequest({ category_id, community, title, body }) {
  return check(await sb.from('requests').insert({ category_id, community, title: title.trim(), body: (body || '').trim() || null }).select().single());
}
export async function closeRequest(id) {
  const { error } = await sb.rpc('close_request', { p_id: id });
  if (error) throw error;
}
export async function deleteRequest(id) {
  const { error } = await sb.from('requests').delete().eq('id', id);
  if (error) throw error;
}
export async function listRequestReplies(requestId) {
  return check(await sb.from('request_replies_public').select('*').eq('request_id', requestId).order('created_at')) ?? [];
}
export async function replyRequest({ requestId, workerId, body }) {
  return check(await sb.from('request_replies').insert({ request_id: requestId, worker_id: workerId, body: body.trim() }).select().single());
}

export async function listStatuses() {
  return check(await sb.from('statuses_public').select('*').order('created_at', { ascending: false }).limit(200)) ?? [];
}
export async function createStatus({ ownerId, workerId, body, blob = null }) {
  let photo = null;
  try {
    if (blob) photo = await uploadBlob(ownerId, blob, 'status');
    return check(await sb.from('statuses').insert({ worker_id: workerId, body: (body || '').trim(), photo }).select().single());
  } catch (e) { await removePaths([photo]); throw e; }
}
export async function deleteStatus(st) {
  const { error } = await sb.from('statuses').delete().eq('id', st.id);
  if (error) throw error;
  await removePaths([st.photo]);
}

export async function listMural({ kind = null, community = null, offset = 0, limit = 15 } = {}) {
  let q = sb.from('mural_public').select('*').order('created_at', { ascending: false }).range(offset, offset + limit - 1);
  if (kind) q = q.eq('kind', kind);
  if (community) q = q.eq('community', community);
  return check(await q) ?? [];
}
export async function createMural({ ownerId, kind, community, body, blob = null }) {
  let photo = null;
  try {
    if (blob) photo = await uploadBlob(ownerId, blob, 'mural');
    return check(await sb.from('mural_posts').insert({ kind, community, body: body.trim(), photo }).select().single());
  } catch (e) { await removePaths([photo]); throw e; }
}
export async function deleteMural(post) {
  const { error } = await sb.from('mural_posts').delete().eq('id', post.id);
  if (error) throw error;
  await removePaths([post.photo]);
}
export async function setMuralLike(postId, on) {
  if (on) {
    const { error } = await sb.from('mural_likes').insert({ post_id: postId });
    if (error && error.code !== '23505') throw error;
  } else {
    const { error } = await sb.from('mural_likes').delete().eq('post_id', postId);
    if (error) throw error;
  }
}
export async function listMuralComments(postId) {
  return check(await sb.from('mural_comments_public').select('*').eq('post_id', postId).order('created_at').limit(200)) ?? [];
}
export async function addMuralComment(postId, body) {
  return check(await sb.from('mural_comments').insert({ post_id: postId, body: body.trim() }).select().single());
}
export async function deleteMuralComment(id) {
  const { error } = await sb.from('mural_comments').delete().eq('id', id);
  if (error) throw error;
}

export async function workerAchievements(workerId) {
  try { return check(await sb.rpc('worker_achievements', { p_worker: workerId })); } catch { return null; }
}
export async function workerOfWeek() {
  try {
    // indicação do administrador tem prioridade sobre o cálculo automático
    const sp = check(await sb.from('spotlight_public').select('worker_id, blurb, ends_at').maybeSingle());
    if (sp) {
      const w = check(await sb.from('workers_public').select('*').eq('id', sp.worker_id).maybeSingle());
      if (w) return { ...w, spotlight_blurb: sp.blurb, spotlight_ends: sp.ends_at };
    }
  } catch { /* cai no cálculo automático */ }
  try { return (check(await sb.rpc('worker_of_week')) ?? [])[0] ?? null; } catch { return null; }
}
export async function adminSetSpotlight({ workerId, blurb, days = 7, notify = false }) {
  return check(await sb.rpc('admin_set_spotlight', { p_worker: workerId, p_blurb: blurb, p_days: days, p_notify: !!notify }));
}
export async function adminClearSpotlight() { check(await sb.rpc('admin_clear_spotlight')); }
export async function adminCurrentSpotlight() {
  try { return check(await sb.from('spotlight_public').select('worker_id, blurb, ends_at').maybeSingle()); } catch { return null; }
}

// ------------------------------------------------------------------
// Avisos agendados, sugestões e participação
// ------------------------------------------------------------------
export async function adminScheduleBroadcast({ title, body, link, audience, sendAt }) {
  return check(await sb.rpc('admin_schedule_broadcast', { p_title: title, p_body: body, p_link: link, p_audience: audience, p_send_at: sendAt }));
}
export async function adminListScheduled() { return check(await sb.rpc('admin_list_scheduled')) ?? []; }
export async function adminCancelScheduled(id) { check(await sb.rpc('admin_cancel_scheduled', { p_id: id })); }
export async function sendSuggestion(kind, body) { return check(await sb.rpc('send_suggestion', { p_kind: kind, p_body: body })); }
export async function adminListSuggestions(status = null) { return check(await sb.rpc('admin_list_suggestions', { p_status: status })) ?? []; }
export async function adminSetSuggestion(id, status) { check(await sb.rpc('admin_set_suggestion', { p_id: id, p_status: status })); }
export async function adminEngagement() { try { return check(await sb.rpc('admin_engagement')); } catch { return null; } }

// ------------------------------------------------------------------
// Enquetes (o administrador pergunta, a comunidade vota)
// ------------------------------------------------------------------
export async function listPolls({ community = null, onlyOpen = false, limit = 20 } = {}) {
  let q = sb.from('polls_public').select('*').order('created_at', { ascending: false }).limit(limit);
  if (onlyOpen) q = q.eq('is_open', true);
  if (community) q = q.or(`community.is.null,community.eq.${community}`);
  return check(await q) ?? [];
}
export async function votePoll(pollId, optionId) {
  const { error } = await sb.from('poll_votes').insert({ poll_id: pollId, option_id: optionId });
  if (error) throw error;
}
export async function adminCreatePoll({ question, options, community = null, days = null, notify = false }) {
  return check(await sb.rpc('admin_create_poll', { p_question: question, p_options: options, p_community: community || null, p_days: days, p_notify: !!notify }));
}
export async function adminSetPollClosed(id, closed) {
  const { error } = await sb.from('polls').update({ closed }).eq('id', id);
  if (error) throw error;
}
export async function adminDeletePoll(id) {
  const { error } = await sb.from('polls').delete().eq('id', id);
  if (error) throw error;
}

// ------------------------------------------------------------------
// Novidades do administrador (todo mundo já segue; cada novidade vira aviso)
// ------------------------------------------------------------------
export async function listNews(limit = 20) {
  return check(await sb.from('admin_news_public').select('*').order('created_at', { ascending: false }).limit(limit)) ?? [];
}
export async function myNewsFollow() { try { return !!check(await sb.rpc('my_news_follow')); } catch { return true; } }
export async function setNewsFollow(follow) { return check(await sb.rpc('set_news_follow', { p_follow: !!follow })); }
export async function adminPostNews({ title, body, link }) { return check(await sb.rpc('admin_post_news', { p_title: title, p_body: body, p_link: link || null })); }
export async function adminDeleteNews(id) { check(await sb.rpc('admin_delete_news', { p_id: id })); }

// ------------------------------------------------------------------
// Favoritos (salvar profissionais)
// ------------------------------------------------------------------
export async function isFavorite(workerId) {
  return !!check(await sb.from('favorites').select('worker_id').eq('worker_id', workerId).maybeSingle());
}
export async function myFavoriteIds() {
  return (check(await sb.from('favorites').select('worker_id')) ?? []).map((r) => r.worker_id);
}
export async function setFavorite(workerId, on) {
  if (on) {
    const { error } = await sb.from('favorites').insert({ worker_id: workerId });
    if (error && error.code !== '23505') throw error;
  } else {
    const { error } = await sb.from('favorites').delete().eq('worker_id', workerId);
    if (error) throw error;
  }
}
export async function listFavorites() {
  const rows = check(await sb.from('favorites').select('worker_id, created_at').order('created_at', { ascending: false })) ?? [];
  if (!rows.length) return [];
  const ids = rows.map((r) => r.worker_id);
  const ws = check(await sb.from('workers_public').select('*').in('id', ids)) ?? [];
  const by = new Map(ws.map((w) => [w.id, w]));
  return ids.map((id) => by.get(id)).filter(Boolean);
}

// ------------------------------------------------------------------
// Aplicativo Android: aparelho que recebe avisos (FCM)
// ------------------------------------------------------------------
export async function saveDeviceToken(token) {
  check(await sb.rpc('save_device_token', { p_token: token, p_platform: 'android' }));
}
export async function removeDeviceToken(token) {
  check(await sb.rpc('remove_device_token', { p_token: token }));
}
