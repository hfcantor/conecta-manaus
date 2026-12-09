// Painel administrativo (protegido por login + tabela admins + RLS)
import {
  html, icon, avatar, mount, $, $$, toast, confirmDialog, promptDialog, openModal, withBusy, errorState, emptyState, iconNames, skeletonCards,
} from '../ui.js';
import * as api from '../api.js';
import { renderAuthCard } from './auth.js';
import { renderWorkerForm } from './register.js';
import { statusPill } from '../components.js';
import { pollCard } from '../polls.js';
import { friendlyError, formatWhatsapp, slugify, timeAgo, servesLabel, COMMUNITIES } from '../utils.js';

export const TABS = [
  ['resumo', 'Resumo', 'chart-column'],
  ['profissionais', 'Aprovar', 'users-round'],
  ['denuncias', 'Denúncias', 'flag'],
  ['vip', 'VIP', 'crown'],
  ['enquetes', 'Enquetes', 'chart-column'],
  ['novidades', 'Novidades', 'megaphone'],
  ['semana', 'Da semana', 'star'],
  ['sugestoes', 'Sugestões', 'message-square'],
  ['avisos', 'Avisos', 'megaphone'],
  ['seguranca', 'Segurança', 'shield-check'],
  ['categorias', 'Categorias', 'layers'],
];
const REASON_LABEL = {
  golpe: 'Golpe / tentou enganar', perfil_falso: 'Perfil falso', numero_errado: 'WhatsApp errado',
  conteudo_improprio: 'Conteúdo impróprio', outro: 'Outro motivo',
};

export async function adminView({ el, ctx, params, isCurrent }) {
  const { state } = ctx;
  if (!state.user) {
    mount(el, html`<div class="container"><div data-auth></div></div>`);
    renderAuthCard($('[data-auth]', el), {
      mode: 'login', allowSignup: false, title: 'Administração', intro: 'Entre com a conta de administrador do Conecta Manaus.',
      onAuthed: () => ctx.rerender(),
    });
    return;
  }
  if (!state.admin) {
    mount(el, html`<div class="container" style="padding-top:24px">${emptyState({
      iconName: 'lock', title: 'Acesso restrito',
      text: 'Esta conta não é de administrador. Se você deveria ter acesso, peça para o responsável liberar o seu e-mail.',
      action: html`<div class="row" style="justify-content:center"><a class="btn btn-primary" href="#/">Voltar ao início</a>
        <button class="btn btn-outline" type="button" data-logout>Sair e entrar com outra conta</button></div>`,
    })}</div>`);
    $('[data-logout]', el).addEventListener('click', async () => { await api.signOut(); ctx.rerender(); });
    return;
  }

  const route = (params[0] ?? '').replace(/^\/+|\/+$/g, '');
  if (route.startsWith('editar/')) return editWorkerPage({ el, ctx, id: route.slice(7), isCurrent });
  const tab = TABS.some(([k]) => k === route) ? route : 'resumo';

  mount(el, html`<div class="container route-enter">
    <div class="page-head"><h1>Painel do administrador</h1><p class="muted">${state.user.email}</p></div>
    <div class="admin-tabs" role="tablist" aria-label="Seções">
      ${TABS.map(([k, label, ic]) => html`<button type="button" role="tab" data-tab="${k}" aria-selected="${String(k === tab)}">${icon(ic, { size: 20 })} ${label}${k === 'denuncias' ? html`<span class="count-bubble" data-open-reports hidden>0</span>` : ''}</button>`)}
    </div>
    <div data-body>${skeletonCards(3)}</div></div>`);
  $$('[data-tab]', el).forEach((b) => b.addEventListener('click', () => ctx.navigate('/admin/' + b.dataset.tab)));
  // no celular a barra de abas rola: deixa a aba atual visível
  const cur = $('[data-tab][aria-selected=true]', el);
  if (cur?.parentElement) cur.parentElement.scrollLeft = Math.max(0, cur.offsetLeft - 16);
  const body = $('[data-body]', el);
  const guard = { isCurrent };
  try {
    if (tab === 'resumo') await tabSummary(body, ctx, guard);
    if (tab === 'profissionais') await tabWorkers(body, ctx, guard);
    if (tab === 'denuncias') await tabReports(body, ctx, guard);
    if (tab === 'categorias') await tabCategories(body, ctx, guard);
    if (tab === 'vip') await tabVip(body, ctx, guard);
    if (tab === 'enquetes') await tabPolls(body, ctx, guard);
    if (tab === 'novidades') await tabNews(body, ctx, guard);
    if (tab === 'semana') await tabSpotlight(body, ctx, guard);
    if (tab === 'sugestoes') await tabSuggestions(body, ctx, guard);
    if (tab === 'avisos') await tabBroadcast(body, ctx, guard);
    if (tab === 'seguranca') await tabSecurity(body, ctx, guard);
  } catch (e) {
    if (!isCurrent()) return;
    mount(body, errorState(friendlyError(e)));
    $('[data-retry]', body)?.addEventListener('click', () => ctx.rerender());
  }
}

// ---------------------------------------------------------------------
// Resumo / estatísticas
// ---------------------------------------------------------------------
function downloadCsv(name, rows) {
  const esc = (v) => { const t = String(v ?? ''); return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const csv = '\ufeff' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const STATUS_PT = { pending: 'Aguardando', approved: 'Aprovado', rejected: 'Rejeitado' };

async function tabSummary(body, ctx, { isCurrent }) {
  const [s, vip, ov, eng] = await Promise.all([api.adminStats(), api.adminVipStats().catch(() => null), api.adminOverview().catch(() => null), api.adminEngagement()]);
  if (!isCurrent()) return;
  const money = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const bubble = $('[data-open-reports]'); if (bubble && s.reports_open > 0) { bubble.hidden = false; bubble.textContent = s.reports_open; }
  const w = s.workers, ev = s.events_30d;
  const maxOf = (arr) => Math.max(1, ...arr.map((x) => x.count));
  const bars = (arr, cls = '') => html`<ul class="bars">${arr.map((x) => html`<li><div class="bar-label"><span>${x.name}</span><span>${x.count}</span></div>
      <div class="bar ${cls}"><i style="width:${Math.round((x.count / maxOf(arr)) * 100)}%"></i></div></li>`)}</ul>`;
  const maxDay = Math.max(1, ...s.daily.map((d) => Math.max(d.visits, d.whatsapp)));
  mount(body, html`
    ${w.pending > 0 ? html`<div class="alert warn">${icon('clock')}<div><strong>${w.pending} cadastro${w.pending > 1 ? 's' : ''} aguardando aprovação</strong>
      <p><a href="#/admin/profissionais">Revisar agora</a></p></div></div>` : ''}
    ${ov ? html`<div class="kpis">
      <div class="card kpi"><b>${ov.users}</b><span>Contas no total</span></div>
      <div class="card kpi"><b>${ov.clients}</b><span>Clientes (sem cadastro de serviço)</span></div>
      <div class="card kpi warn"><b>${ov.reports_open}</b><span>Denúncias abertas</span></div>
      <div class="card kpi"><b>${ov.push_devices}</b><span>Celulares com avisos ligados</span></div>
      <div class="card kpi"><b>${ov.posts_7d}</b><span>Publicações (7 dias)</span></div>
      <div class="card kpi"><b>${ov.reviews_7d}</b><span>Avaliações (7 dias)</span></div>
      <div class="card kpi"><b>${ov.messages_7d}</b><span>Mensagens (7 dias)</span></div>
      <div class="card kpi"><b>${ov.banned}</b><span>Contas suspensas</span></div>
    </div><h2 style="margin-top:22px">Profissionais</h2>` : ''}
    ${eng ? html`<h2 style="margin-top:22px">Participação da comunidade</h2><div class="kpis">
      <div class="card kpi"><b>${eng.signups_7d}</b><span>Contas novas (7 dias)</span>
        <span class="delta ${eng.signups_7d >= eng.signups_prev_7d ? '' : 'muted'}">${eng.signups_7d >= eng.signups_prev_7d ? '▲' : '▼'} semana anterior: ${eng.signups_prev_7d}</span></div>
      <div class="card kpi"><b>${eng.polls_open}</b><span>Enquetes abertas</span></div>
      <div class="card kpi green"><b>${eng.votes_7d}</b><span>Votos (7 dias) • ${eng.votes_total} no total</span></div>
      <div class="card kpi ${eng.suggestions_new > 0 ? 'warn' : ''}"><b>${eng.suggestions_new}</b><span>Sugestões novas ${eng.suggestions_new > 0 ? html`• <a href="#/admin/sugestoes">ler</a>` : ''}</span></div>
      <div class="card kpi"><b>${eng.scheduled_pending}</b><span>Avisos agendados</span></div>
    </div><h2 style="margin-top:22px">Profissionais</h2>` : ''}
    <div class="kpis">
      <div class="card kpi"><b>${w.total}</b><span>Cadastros no total</span></div>
      <div class="card kpi warn"><b>${w.pending}</b><span>Aguardando aprovação</span></div>
      <div class="card kpi green"><b>${w.approved}</b><span>Aprovados (públicos)</span></div>
      <div class="card kpi"><b>${s.reports_open}</b><span>Denúncias abertas</span></div>
    </div>
    ${vip ? html`<h2 style="margin-top:22px">${icon('crown', { size: 22 })} VIP</h2>
    <div class="kpis">
      <div class="card kpi green"><b>${vip.vip_active}</b><span>VIPs ativos</span></div>
      <div class="card kpi"><b>${money(vip.paid_30d)}</b><span>Recebido em 30 dias</span></div>
      <div class="card kpi"><b>${money(vip.paid_total)}</b><span>Recebido no total</span></div>
    </div>
    ${vip.recent.length ? html`<section class="card block"><h3 style="margin:0 0 8px">Últimos pedidos</h3><ul class="pay-list">${vip.recent.map((p) => html`<li>
      <span>${p.full_name ?? '—'} • ${p.plan === 'anual' ? 'Anual' : 'Mensal'} • ${money(p.amount)}</span><span class="muted small">${timeAgo(p.created_at)}</span>
      <span class="pill ${p.status === 'paid' ? '' : p.status === 'failed' ? 'danger' : 'warn'}">${p.status === 'paid' ? 'Pago' : p.status === 'failed' ? 'Falhou' : 'Aguardando'}</span></li>`)}</ul></section>` : ''}` : ''}
    <h2 style="margin-top:22px">Acessos nos últimos 30 dias</h2>
    <div class="kpis">
      <div class="card kpi"><b>${ev.visit}</b><span>Visitas</span></div>
      <div class="card kpi"><b>${ev.search}</b><span>Buscas</span></div>
      <div class="card kpi"><b>${ev.profile_view}</b><span>Perfis abertos</span></div>
      <div class="card kpi green"><b>${ev.whatsapp_click}</b><span>Cliques no WhatsApp</span></div>
    </div>
    <div class="two-col">
      <section class="card block" style="margin:0"><h2>Últimos 14 dias</h2>
        <div class="daily" role="img" aria-label="Gráfico de visitas e cliques no WhatsApp por dia">${s.daily.map((d) => html`<div class="day" title="${d.day}: ${d.visits} visitas, ${d.whatsapp} cliques, ${d.signups} cadastros">
          <i class="g" style="height:${Math.round((d.whatsapp / maxDay) * 100)}%"></i><i style="height:${Math.round((d.visits / maxDay) * 100)}%"></i><small>${d.day.slice(8)}</small></div>`)}</div>
        <div class="legend"><span><i style="background:var(--navy-600)"></i>Visitas</span><span><i style="background:var(--green-500)"></i>Cliques no WhatsApp</span></div></section>
      <section class="card block" style="margin:0"><h2>Aprovados por comunidade</h2>
        ${s.by_community.length ? bars(s.by_community) : html`<p class="muted">Sem dados ainda.</p>`}</section>
      <section class="card block" style="margin:0"><h2>Aprovados por categoria</h2>
        ${s.by_category.length ? bars(s.by_category, 'blue') : html`<p class="muted">Sem dados ainda.</p>`}</section>
      <section class="card block" style="margin:0"><h2>Mais procurados</h2>
        ${s.top_searches.length ? bars(s.top_searches.map((x) => ({ name: x.term, count: x.count }))) : html`<p class="muted">Ninguém pesquisou ainda.</p>`}
        <h3 style="margin-top:18px">Perfis mais vistos</h3>
        ${s.top_workers.length ? html`<ul class="bars">${s.top_workers.map((x) => html`<li><div class="bar-label"><a href="#/profissional/${x.id}">${x.name}</a><span>${x.views} vis. • ${x.clicks} cliques</span></div></li>`)}</ul>` : html`<p class="muted">Sem dados ainda.</p>`}</section>
    </div>`);
}

// ---------------------------------------------------------------------
// Profissionais
// ---------------------------------------------------------------------
async function tabWorkers(body, ctx, { isCurrent }) {
  let status = 'pending', q = '';
  mount(body, html`<div class="toolbar">
      <label class="sr-only" for="a-q">Buscar por nome ou profissão</label>
      <input class="input" id="a-q" type="search" placeholder="Buscar por nome ou profissão…" autocomplete="off">
      <label class="sr-only" for="a-st">Situação</label>
      <select class="input" id="a-st" style="max-width:240px">
        <option value="pending">Aguardando aprovação</option><option value="approved">Aprovados</option>
        <option value="rejected">Rejeitados</option><option value="">Todos</option></select>
      <button class="btn btn-outline" type="button" data-export>${icon('download', { size: 18 })} Baixar planilha</button></div>
    <div data-list>${skeletonCards(3)}</div>`);
  const list = $('[data-list]', body);
  const load = async () => {
    mount(list, skeletonCards(3));
    try {
      const rows = await api.adminListWorkers({ status: status || null, q });
      if (!isCurrent()) return;
      if (!rows.length) {
        mount(list, emptyState({ iconName: 'users-round', title: 'Nenhum cadastro aqui', text: status === 'pending' ? 'Não há cadastros esperando aprovação. 🎉' : 'Nada encontrado com esse filtro.' }));
        return;
      }
      mount(list, html`<div class="admin-list">${rows.map(workerRow)}</div>`);
    } catch (e) { mount(list, errorState(friendlyError(e))); $('[data-retry]', list)?.addEventListener('click', load); }
  };
  $('#a-st', body).addEventListener('change', (e) => { status = e.target.value; load(); });
  $('[data-export]', body).addEventListener('click', async (ev) => {
    await withBusy(ev.currentTarget, async () => {
      try {
        const rows = await api.adminListWorkers({ status: status || null, q, limit: 5000 });
        if (!rows.length) { toast('Não há nada para baixar com esse filtro.', 'error'); return; }
        downloadCsv(`profissionais-${new Date().toISOString().slice(0, 10)}.csv`, [
          ['Nome', 'Profissão', 'Comunidade', 'Atende também', 'WhatsApp', 'Situação', 'Cadastrado em'],
          ...rows.map((w) => [w.full_name, w.profession, w.community, (w.serves_communities ?? []).filter((c) => c !== w.community).join(', '),
            formatWhatsapp(w.whatsapp), STATUS_PT[w.status] ?? w.status, new Date(w.created_at).toLocaleDateString('pt-BR')]),
        ]);
        toast(`Planilha com ${rows.length} ${rows.length === 1 ? 'profissional' : 'profissionais'} baixada.`, 'success');
      } catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Gerando…');
  });
  let t; $('#a-q', body).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; load(); }, 350); });

  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = b.dataset.id, act = b.dataset.act;
    const row = b.closest('[data-row]'); const name = row?.dataset.name ?? '';
    try {
      if (act === 'approve') { await withBusy(b, () => api.adminSetStatus(id, 'approved')); toast(`${name} aprovado(a).`, 'success'); }
      if (act === 'reject') {
        const reason = await promptDialog({ title: 'Rejeitar cadastro', message: `${name} verá o motivo e poderá corrigir e reenviar.`, label: 'Motivo (opcional)', placeholder: 'Ex.: foto não mostra o rosto; WhatsApp parece errado', confirmText: 'Rejeitar' });
        if (reason === null) return;
        await withBusy(b, () => api.adminSetStatus(id, 'rejected', reason || null)); toast('Cadastro rejeitado.', 'info');
      }
      if (act === 'pending') { await withBusy(b, () => api.adminSetStatus(id, 'pending')); toast('Voltou para a fila de aprovação.', 'info'); }
      if (act === 'feature') { await withBusy(b, () => api.adminSetFeatured(id, b.dataset.value === '1')); toast(b.dataset.value === '1' ? 'Profissional em destaque.' : 'Destaque removido.', 'success'); }
      if (act === 'delete') {
        const ok = await confirmDialog({ title: 'Excluir cadastro?', message: `${name} e todas as fotos serão apagados para sempre.`, confirmText: 'Excluir', danger: true });
        if (!ok) return;
        const full = await api.getWorkerFull(id);
        await api.deleteWorker(full); toast('Cadastro excluído.', 'success');
      }
      if (act === 'vip') {
        const v = await promptDialog({ title: `VIP para ${name}`, message: 'Quantos dias de VIP a partir de hoje? Digite 0 para tirar o VIP. (Use para cortesias ou pagamentos feitos fora do app.)', label: 'Dias', placeholder: 'Ex.: 30', confirmText: 'Salvar', maxLength: 3, required: true });
        if (v === null) return;
        const days = parseInt(v, 10);
        if (!Number.isFinite(days) || days < 0 || days > 800) { toast('Digite um número de 0 a 800.', 'error'); return; }
        await withBusy(b, () => api.adminSetVip(id, days)); toast(days ? `VIP ativo por ${days} dias.` : 'VIP removido.', 'success');
      }
      if (['approve', 'reject', 'pending', 'feature', 'delete', 'vip'].includes(act)) load();
    } catch (er) { toast(friendlyError(er), 'error'); }
  });
  await load();
}

function workerRow(w) {
  return html`<article class="card admin-item" data-row data-name="${w.full_name}">
    <div class="top">${avatar(w.full_name, api.photoUrl(w.photo_path), 56)}
      <div class="who"><b>${w.full_name} ${w.featured ? icon('star', { size: 16, cls: 'star' }) : ''} ${w.vip_until && new Date(w.vip_until) > new Date() ? html`<span class="badge-vip sm">${icon('crown', { size: 12 })} VIP até ${new Date(w.vip_until).toLocaleDateString('pt-BR')}</span>` : ''}</b>
        <span class="muted small">${w.profession} • ${w.community} • ${formatWhatsapp(w.whatsapp)}</span></div>
      ${statusPill(w.status)}</div>
    ${w.status === 'rejected' && w.rejection_reason ? html`<p class="small muted" style="margin:0">Motivo: ${w.rejection_reason}</p>` : ''}
    <p class="small muted" style="margin:0">Cadastrado ${timeAgo(w.created_at)} — ${servesLabel(w.serves_communities, 5)}</p>
    <div class="admin-actions">
      ${w.status !== 'approved' ? html`<button class="btn btn-primary btn-sm" data-act="approve" data-id="${w.id}" type="button">${icon('check', { size: 18 })} Aprovar</button>` : ''}
      ${w.status !== 'rejected' ? html`<button class="btn btn-danger-outline btn-sm" data-act="reject" data-id="${w.id}" type="button">${icon('x', { size: 18 })} Rejeitar</button>` : ''}
      ${w.status === 'approved' ? html`<button class="btn btn-outline btn-sm" data-act="feature" data-id="${w.id}" data-value="${w.featured ? '0' : '1'}" type="button">${icon('star', { size: 18 })} ${w.featured ? 'Tirar destaque' : 'Destacar'}</button>` : ''}
      ${w.status === 'approved' ? html`<button class="btn btn-outline btn-sm" data-act="vip" data-id="${w.id}" type="button">${icon('crown', { size: 18 })} VIP</button>` : ''}
      ${w.status === 'approved' ? html`<button class="btn btn-ghost btn-sm" data-act="pending" data-id="${w.id}" type="button">Suspender</button>` : ''}
      <a class="btn btn-outline btn-sm" href="#/profissional/${w.id}">${icon('eye', { size: 18 })} Ver</a>
      <a class="btn btn-outline btn-sm" href="#/admin/editar/${w.id}">${icon('pencil', { size: 18 })} Editar</a>
      <button class="btn btn-danger-outline btn-sm" data-act="delete" data-id="${w.id}" type="button">${icon('trash-2', { size: 18 })} Excluir</button>
    </div></article>`;
}

async function editWorkerPage({ el, ctx, id, isCurrent }) {
  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  try {
    const [catalog, worker] = await Promise.all([api.getCatalog({ force: true }), api.getWorkerFull(id)]);
    if (!isCurrent()) return;
    if (!worker) { mount(el, html`<div class="container">${emptyState({ title: 'Cadastro não encontrado', action: html`<a class="btn btn-primary" href="#/admin/profissionais">Voltar</a>` })}</div>`); return; }
    mount(el, html`<div class="container"><a class="back-link" href="#/admin/profissionais">${icon('arrow-left', { size: 20 })} Voltar aos profissionais</a>
      <div class="page-head"><h1>Editar: ${worker.full_name}</h1><p class="muted">${statusPill(worker.status)} Você está editando como administrador.</p></div>
      <div data-host></div></div>`);
    await renderWorkerForm($('[data-host]', el), {
      existing: worker, ownerId: worker.user_id, mode: 'admin', catalog,
      onSaved: () => { toast('Cadastro atualizado.', 'success'); ctx.navigate('/admin/profissionais'); },
    });
  } catch (e) {
    mount(el, html`<div class="container">${errorState(friendlyError(e))}</div>`);
    $('[data-retry]', el)?.addEventListener('click', () => ctx.rerender());
  }
}

// ---------------------------------------------------------------------
// Denúncias
// ---------------------------------------------------------------------
const CONTENT_REASON = { spam: 'Spam', ofensivo: 'Ofensa / assédio', golpe: 'Golpe', sexual: 'Conteúdo sexual', violencia: 'Violência / ameaça', outro: 'Outro' };
const CONTENT_TYPE = { post: 'Publicação', comment: 'Comentário', review: 'Avaliação', conversation: 'Conversa (chat)', request: 'Pedido', status: 'Status 24h', mural: 'Aviso do mural', mural_comment: 'Comentário do mural' };

async function tabReports(body, ctx, { isCurrent }) {
  let status = 'open';
  mount(body, html`<div class="toolbar"><label class="sr-only" for="r-st">Situação</label>
    <select class="input" id="r-st" style="max-width:260px"><option value="open">Abertas</option><option value="resolved">Resolvidas</option><option value="dismissed">Descartadas</option><option value="">Todas</option></select></div>
    <h2 style="margin:6px 0 10px">${icon('message-square', { size: 22 })} Conteúdo denunciado</h2>
    <div data-content>${skeletonCards(1)}</div>
    <h2 style="margin:22px 0 10px">${icon('user-round', { size: 22 })} Perfis denunciados</h2>
    <div data-list>${skeletonCards(2)}</div>`);
  const list = $('[data-list]', body);
  const clist = $('[data-content]', body);
  const loadContent = async () => {
    try {
      const rows = await api.adminContentReports(status || null);
      if (!isCurrent()) return;
      if (!rows.length) { mount(clist, html`<p class="muted">Nenhuma denúncia de conteúdo ${status === 'open' ? 'aberta' : 'aqui'}.</p>`); return; }
      mount(clist, html`<div class="admin-list">${rows.map((r) => {
        const link = r.target_type === 'post' || r.target_type === 'comment' ? (r.post_id ? `#/post/${r.post_id}` : null)
          : r.target_type === 'review' && r.worker_id ? `#/profissional/${r.worker_id}?aba=avaliacoes` : null;
        return html`<article class="card admin-item" data-crow data-id="${r.id}" data-type="${r.target_type}" data-target="${r.target_id}">
          <div class="top"><div class="who"><b>${CONTENT_TYPE[r.target_type]} • ${CONTENT_REASON[r.reason] ?? r.reason}</b>
            <span class="muted small">${timeAgo(r.created_at)} • denunciado por ${r.reporter_name ?? '—'}</span></div>
            <span class="pill ${r.status === 'open' ? 'warn' : r.status === 'resolved' ? '' : 'gray'}">${{ open: 'Aberta', resolved: 'Resolvida', dismissed: 'Descartada' }[r.status]}</span></div>
          <p style="margin:0">Autor: ${r.author_worker_id ? html`<a href="#/profissional/${r.author_worker_id}"><b>${r.author_name}</b></a>` : html`<b>${r.author_name ?? 'conta excluída'}</b>`}
            ${r.author_banned ? html`<span class="pill danger">suspenso</span>` : ''}</p>
          ${r.snapshot ? html`<blockquote class="report-snap">${r.snapshot}</blockquote>` : ''}
          ${r.details ? html`<p style="margin:0;white-space:pre-line">Comentário de quem denunciou: “${r.details}”</p>` : ''}
          <div class="admin-actions">
            ${link ? html`<a class="btn btn-outline btn-sm" href="${link}">${icon('eye', { size: 18 })} Ver</a>` : ''}
            ${r.status === 'open' && r.target_type !== 'conversation' ? html`<button class="btn btn-danger-outline btn-sm" type="button" data-cact="delete">${icon('trash-2', { size: 18 })} Apagar conteúdo</button>` : ''}
            ${r.author_banned ? html`<button class="btn btn-outline btn-sm" type="button" data-cact="unban">Reativar autor</button>`
              : html`<button class="btn btn-danger btn-sm" type="button" data-cact="ban">${icon('ban', { size: 18 })} Suspender autor</button>`}
            ${r.status === 'open' ? html`<button class="btn btn-ghost btn-sm" type="button" data-cact="dismissed">Descartar</button>`
              : html`<button class="btn btn-ghost btn-sm" type="button" data-cact="open">Reabrir</button>`}
          </div></article>`;
      })}</div>`);
    } catch (e) { mount(clist, errorState(friendlyError(e))); $('[data-retry]', clist)?.addEventListener('click', loadContent); }
  };
  clist.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cact]'); if (!b) return;
    const row = b.closest('[data-crow]'); const id = row.dataset.id, act = b.dataset.cact;
    try {
      if (act === 'delete') {
        if (!(await confirmDialog({ title: 'Apagar conteúdo?', message: 'O conteúdo denunciado será apagado para todos.', confirmText: 'Apagar', danger: true }))) return;
        await withBusy(b, async () => { await api.adminDeleteContent(row.dataset.type, row.dataset.target); await api.adminSetContentReport(id, 'resolved'); });
        toast('Conteúdo apagado.', 'success');
      } else if (act === 'ban') {
        const reason = await promptDialog({ title: 'Suspender autor', message: 'A pessoa não poderá mais publicar, comentar, avaliar nem mandar mensagens, e o conteúdo dela some. Se for profissional, o perfil sai do ar.', label: 'Motivo', required: true, confirmText: 'Suspender' });
        if (reason === null) return;
        await api.adminBanFromReport(id, true, reason); toast('Autor suspenso.', 'success');
      } else if (act === 'unban') {
        await api.adminBanFromReport(id, false); toast('Conta reativada. Se for profissional, aprove o perfil de novo na aba Profissionais.', 'info');
      } else {
        await api.adminSetContentReport(id, act); toast('Denúncia atualizada.', 'success');
      }
      loadContent();
    } catch (er) { toast(friendlyError(er), 'error'); }
  });
  const load = async () => {
    try {
      const rows = await api.adminListReports({ status: status || null });
      if (!isCurrent()) return;
      const open = status === 'open' ? rows.length : null;
      const bubble = $('[data-open-reports]'); if (bubble && open !== null) { bubble.hidden = open === 0; bubble.textContent = open; }
      if (!rows.length) { mount(list, emptyState({ iconName: 'shield-check', title: 'Nenhuma denúncia aqui', text: 'Tudo tranquilo por enquanto.' })); return; }
      mount(list, html`<div class="admin-list">${rows.map((r) => html`<article class="card admin-item" data-row data-id="${r.id}">
        <div class="top"><div class="who"><b>${REASON_LABEL[r.reason] ?? r.reason}</b><span class="muted small">${timeAgo(r.created_at)}</span></div>
          <span class="pill ${r.status === 'open' ? 'warn' : r.status === 'resolved' ? '' : 'gray'}">${{ open: 'Aberta', resolved: 'Resolvida', dismissed: 'Descartada' }[r.status]}</span></div>
        <p style="margin:0">Contra: ${r.worker ? html`<a href="#/profissional/${r.worker.id}"><b>${r.worker.full_name}</b></a> (${r.worker.profession}) ${statusPill(r.worker.status)}` : html`<i>cadastro excluído</i>`}</p>
        ${r.details ? html`<p style="margin:0;white-space:pre-line">“${r.details}”</p>` : ''}
        ${r.contact ? html`<p class="small muted" style="margin:0">Contato de quem denunciou: ${r.contact}</p>` : ''}
        ${r.admin_note ? html`<p class="small muted" style="margin:0">Nota: ${r.admin_note}</p>` : ''}
        <div class="admin-actions">
          ${r.status === 'open' ? html`
            ${r.worker && r.worker.status === 'approved' ? html`<button class="btn btn-danger btn-sm" type="button" data-act="suspend" data-id="${r.id}" data-worker="${r.worker.id}">Rejeitar profissional e resolver</button>` : ''}
            <button class="btn btn-primary btn-sm" type="button" data-act="resolved" data-id="${r.id}">${icon('check', { size: 18 })} Marcar como resolvida</button>
            <button class="btn btn-outline btn-sm" type="button" data-act="dismissed" data-id="${r.id}">Descartar</button>`
    : html`<button class="btn btn-outline btn-sm" type="button" data-act="open" data-id="${r.id}">Reabrir</button>`}
        </div></article>`)}</div>`);
    } catch (e) { mount(list, errorState(friendlyError(e))); $('[data-retry]', list)?.addEventListener('click', load); }
  };
  $('#r-st', body).addEventListener('change', (e) => { status = e.target.value; load(); loadContent(); });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    try {
      if (act === 'suspend') {
        const reason = await promptDialog({ title: 'Rejeitar profissional', message: 'O perfil sai do ar e o profissional vê o motivo.', label: 'Motivo', required: true, confirmText: 'Rejeitar e resolver' });
        if (reason === null) return;
        await api.adminSetStatus(b.dataset.worker, 'rejected', reason);
        await api.adminUpdateReport(id, 'resolved', 'Perfil rejeitado: ' + reason);
        toast('Perfil rejeitado e denúncia resolvida.', 'success');
      } else {
        const note = act === 'resolved' || act === 'dismissed'
          ? await promptDialog({ title: act === 'resolved' ? 'Resolver denúncia' : 'Descartar denúncia', label: 'Anotação (opcional)', placeholder: 'O que foi feito?', confirmText: 'Confirmar' }) : null;
        if ((act === 'resolved' || act === 'dismissed') && note === null) return;
        await api.adminUpdateReport(id, act, note || null);
        toast('Denúncia atualizada.', 'success');
      }
      load();
    } catch (er) { toast(friendlyError(er), 'error'); }
  });
  loadContent();
  await load();
}

// ---------------------------------------------------------------------
// Categorias e profissões
// ---------------------------------------------------------------------
function pickIcon(current) {
  return new Promise((resolve) => {
    let chosen = null;
    const m = openModal(html`<h2 class="modal-title">Escolher ícone</h2>
      <div class="icon-opts" role="radiogroup">${iconNames().map((n) => html`<label title="${n}"><input type="radio" name="ic" value="${n}" ${n === current ? 'checked' : ''}><span>${icon(n, { size: 22 })}</span></label>`)}</div>
      <div class="modal-actions" style="margin-top:14px"><button class="btn btn-ghost" data-no type="button">Cancelar</button><button class="btn btn-primary" data-yes type="button">Usar este ícone</button></div>`,
    { title: 'Escolher ícone', onClose: () => resolve(chosen) });
    $('[data-no]', m.el).addEventListener('click', () => m.close());
    $('[data-yes]', m.el).addEventListener('click', () => { chosen = $('input[name=ic]:checked', m.el)?.value ?? null; m.close(); });
  });
}

async function tabCategories(body, ctx, { isCurrent }) {
  const draw = async () => {
    const catalog = await api.getCatalog({ force: true });
    if (!isCurrent()) return;
    mount(body, html`
      <section class="card cat-edit" aria-label="Nova categoria"><h3 style="margin:0">Nova categoria</h3>
        <form class="inline-form" data-new-cat novalidate>
          <label class="field" style="margin:0"><span class="label">Nome</span><input class="input" name="name" maxlength="60" placeholder="Ex.: Saúde"></label>
          <label class="field" style="margin:0"><span class="label">Ícone</span><button class="btn btn-outline" type="button" data-pick data-icon="briefcase">${icon('briefcase', { size: 22 })} Escolher</button></label>
          <label class="field" style="margin:0"><span class="label">Ordem</span><input class="input" name="sort_order" type="number" value="${catalog.length + 1}" min="0" max="999"></label>
          <button class="btn btn-primary" type="submit">Criar</button></form></section>
      ${catalog.map((c) => html`<section class="card cat-edit" data-cat="${c.id}">
        <div class="head"><span class="status-ico approved" style="width:44px;height:44px;border-radius:14px">${icon(c.icon, { size: 22 })}</span>
          <b style="font-size:1.1rem">${c.name}</b>${c.active ? '' : html`<span class="pill gray">Oculta</span>`}</div>
        <form class="inline-form" data-edit-cat novalidate>
          <label class="field" style="margin:0"><span class="label">Nome</span><input class="input" name="name" maxlength="60" value="${c.name}"></label>
          <label class="field" style="margin:0"><span class="label">Ícone</span><button class="btn btn-outline" type="button" data-pick data-icon="${c.icon}">${icon(c.icon, { size: 22 })} Trocar</button></label>
          <label class="field" style="margin:0"><span class="label">Ordem</span><input class="input" name="sort_order" type="number" value="${c.sort_order}" min="0" max="999"></label>
          <div class="row"><label class="choice check" style="flex:1"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}><span style="min-height:48px;padding:8px 12px">Visível</span></label>
            <button class="btn btn-primary btn-sm" type="submit">Salvar</button>
            <button class="btn btn-danger-outline btn-sm" type="button" data-del-cat aria-label="Excluir categoria ${c.name}">${icon('trash-2', { size: 18 })}</button></div></form>
        <div><span class="label">Profissões desta categoria</span>
          <div class="prof-list" style="margin:8px 0">${c.professions.length ? c.professions.map((p) => html`<span class="prof-item ${p.active ? '' : 'off'}" data-prof="${p.id}">${icon(p.icon, { size: 16 })} ${p.name}
            <button type="button" data-toggle-prof aria-label="${p.active ? 'Ocultar' : 'Mostrar'} ${p.name}">${icon(p.active ? 'eye-off' : 'eye', { size: 16 })}</button>
            <button type="button" data-del-prof aria-label="Excluir ${p.name}">${icon('x', { size: 16 })}</button></span>`) : html`<span class="muted small">Nenhuma profissão ainda.</span>`}</div>
          <form class="inline-form" data-new-prof novalidate style="grid-template-columns:1fr auto auto">
            <input class="input" name="name" maxlength="60" placeholder="Nova profissão (ex.: Soldador)" aria-label="Nome da nova profissão">
            <button class="btn btn-outline" type="button" data-pick data-icon="briefcase" aria-label="Escolher ícone">${icon('briefcase', { size: 22 })}</button>
            <button class="btn btn-primary btn-sm" type="submit">Adicionar</button></form></div>
      </section>`)}`);
  };

  body.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const name = await pickIcon(pick.dataset.icon);
      if (name) { pick.dataset.icon = name; mount(pick, html`${icon(name, { size: 22 })} ${pick.closest('[data-new-prof]') ? '' : 'Ícone escolhido'}`); }
      return;
    }
    const catBox = e.target.closest('[data-cat]');
    try {
      if (e.target.closest('[data-del-cat]')) {
        const c = (await api.getCatalog()).find((x) => x.id === catBox.dataset.cat);
        const ok = await confirmDialog({ title: `Excluir "${c.name}"?`, message: 'As profissões dessa categoria também serão apagadas. Os cadastros existentes continuam, mas ficam sem categoria. Se preferir, desmarque "Visível" para só esconder.', confirmText: 'Excluir', danger: true });
        if (!ok) return;
        await api.adminDeleteCategory(c.id); toast('Categoria excluída.', 'success'); await draw();
      }
      const tp = e.target.closest('[data-toggle-prof]');
      if (tp) {
        const pid = tp.closest('[data-prof]').dataset.prof;
        const p = (await api.getCatalog()).flatMap((c) => c.professions).find((x) => x.id === pid);
        await api.adminSaveProfession({ id: pid, active: !p.active }); await draw();
      }
      const dp = e.target.closest('[data-del-prof]');
      if (dp) {
        const pid = dp.closest('[data-prof]').dataset.prof;
        const ok = await confirmDialog({ title: 'Excluir profissão?', message: 'Ela some da lista do formulário. Cadastros já feitos não mudam.', confirmText: 'Excluir', danger: true });
        if (!ok) return;
        await api.adminDeleteProfession(pid); await draw();
      }
    } catch (er) { toast(friendlyError(er), 'error'); }
  });

  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      if (f.matches('[data-new-cat]')) {
        const name = f.name.value.trim();
        if (name.length < 2) { toast('Digite o nome da categoria.', 'error'); return; }
        await api.adminSaveCategory({ name, slug: slugify(name), icon: $('[data-pick]', f).dataset.icon, sort_order: Number(f.sort_order.value) || 0, active: true });
        toast('Categoria criada.', 'success'); await draw();
      } else if (f.matches('[data-edit-cat]')) {
        const id = f.closest('[data-cat]').dataset.cat;
        const name = f.name.value.trim();
        if (name.length < 2) { toast('Digite o nome da categoria.', 'error'); return; }
        await api.adminSaveCategory({ id, name, icon: $('[data-pick]', f).dataset.icon, sort_order: Number(f.sort_order.value) || 0, active: f.active.checked });
        toast('Categoria salva.', 'success'); await draw();
      } else if (f.matches('[data-new-prof]')) {
        const name = f.name.value.trim();
        if (name.length < 2) { toast('Digite o nome da profissão.', 'error'); return; }
        const cid = f.closest('[data-cat]').dataset.cat;
        await api.adminSaveProfession({ category_id: cid, name, icon: $('[data-pick]', f).dataset.icon, sort_order: 99, active: true });
        toast('Profissão adicionada.', 'success'); await draw();
      }
    } catch (er) { toast(/duplicate|23505/i.test(er?.message + er?.code) ? 'Já existe um item com esse nome.' : friendlyError(er), 'error'); }
  });
  await draw();
}

// ---------------------------------------------------------------------
// VIP: planos, preços e quem está VIP
// ---------------------------------------------------------------------
async function tabVip(body, ctx, { isCurrent }) {
  const money = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const [plans, stats, vips] = await Promise.all([api.adminAllVipPlans(), api.adminVipStats(), api.adminVipWorkers()]);
  if (!isCurrent()) return;
  mount(body, html`
    <div class="kpis">
      <div class="card kpi green"><b>${stats.vip_active}</b><span>VIPs ativos</span></div>
      <div class="card kpi"><b>${money(stats.paid_30d)}</b><span>Recebido em 30 dias</span></div>
      <div class="card kpi"><b>${money(stats.paid_total)}</b><span>Recebido no total</span></div>
    </div>
    <h2 style="margin-top:22px">${icon('settings', { size: 22 })} Planos e preços</h2>
    <p class="muted small" style="margin-top:0">O novo preço vale para as próximas compras. Quem já pagou continua com o que comprou.</p>
    <div class="admin-list">${plans.map((p) => html`<form class="card admin-item vip-plan-form" data-plan="${p.code}" novalidate>
      <div class="top"><div class="who"><b>${p.code === 'anual' ? 'Plano Anual' : 'Plano Mensal'}</b></div>
        <label class="check-row" style="margin:0"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> <span>À venda</span></label></div>
      <div class="row">
        <label class="field" style="flex:1;min-width:140px;margin:0"><span class="label">Nome no app</span><input class="input" name="name" maxlength="40" value="${p.name}"></label>
        <label class="field" style="width:130px;margin:0"><span class="label">Preço (R$)</span><input class="input" name="price" inputmode="decimal" value="${String(p.price).replace('.', ',')}"></label>
        <label class="field" style="width:110px;margin:0"><span class="label">Dias</span><input class="input" name="days" inputmode="numeric" value="${p.days}"></label>
      </div>
      <div class="admin-actions"><button class="btn btn-primary btn-sm" type="submit">${icon('check', { size: 18 })} Salvar ${p.code === 'anual' ? 'anual' : 'mensal'}</button></div>
    </form>`)}</div>
    <h2 style="margin-top:22px">${icon('crown', { size: 22 })} Quem está VIP agora</h2>
    ${vips.length ? html`<ul class="pay-list card" style="padding:14px">${vips.map((v) => html`<li><span><b>${v.full_name}</b> — ${v.profession}</span>
      <span class="muted small">até ${new Date(v.vip_until).toLocaleDateString('pt-BR')}</span>
      <a class="btn btn-outline btn-sm" href="#/profissional/${v.id}">Ver</a></li>`)}</ul>`
      : html`<p class="muted">Ninguém está VIP no momento. Para dar VIP de cortesia, use o botão <b>VIP</b> na aba Aprovar → Aprovados.</p>`}
    ${stats.recent.length ? html`<h2 style="margin-top:22px">${icon('clipboard-list', { size: 22 })} Últimos pedidos de pagamento</h2>
      <ul class="pay-list card" style="padding:14px">${stats.recent.map((p) => html`<li>
      <span>${p.full_name ?? '—'} • ${p.plan === 'anual' ? 'Anual' : 'Mensal'} • ${money(p.amount)}</span><span class="muted small">${timeAgo(p.created_at)}</span>
      <span class="pill ${p.status === 'paid' ? '' : p.status === 'failed' ? 'danger' : 'warn'}">${p.status === 'paid' ? 'Pago' : p.status === 'failed' ? 'Não concluído' : 'Aguardando'}</span></li>`)}</ul>` : ''}`);
  body.querySelectorAll('[data-plan]').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const price = Number(String(f.price.value).replace(/[^0-9,.]/g, '').replace(',', '.'));
    const days = parseInt(f.days.value, 10);
    if (!(price > 0) || price > 10000) { toast('Preço inválido.', 'error'); return; }
    if (!(days >= 1 && days <= 800)) { toast('Dias deve ser de 1 a 800.', 'error'); return; }
    await withBusy($('button[type=submit]', f), async () => {
      try { await api.adminSaveVipPlan(f.dataset.plan, { name: f.name.value.trim() || f.dataset.plan, price, days, active: f.active.checked }); toast('Plano salvo.', 'success'); }
      catch (er) { toast(friendlyError(er), 'error'); }
    });
  }));
}

// ---------------------------------------------------------------------
// Enquetes: perguntar para a comunidade e ver o resultado
// ---------------------------------------------------------------------
const POLL_TEMPLATES = [
  { name: 'Serviço que falta', q: 'Qual serviço está faltando na nossa região?', o: ['Eletricista', 'Encanador', 'Mecânico', 'Diarista', 'Outro'] },
  { name: 'Novidade do app', q: 'Qual novidade você quer ver primeiro no app?', o: ['Mais categorias', 'Avaliações melhores', 'Mais fotos dos trabalhos', 'Pedidos de orçamento'] },
  { name: 'Você já usou?', q: 'Você já contratou alguém pelo app?', o: ['Sim, e gostei', 'Sim, mas não gostei', 'Ainda não'] },
  { name: 'Melhor dia', q: 'Qual o melhor dia para um mutirão ou evento?', o: ['Sexta', 'Sábado', 'Domingo'] },
  { name: 'Nota do app', q: 'Que nota você dá para o app hoje?', o: ['Excelente', 'Bom', 'Regular', 'Ruim'] },
  { name: 'Como conheceu', q: 'Como você conheceu o app?', o: ['Por um amigo', 'WhatsApp', 'Redes sociais', 'Loja de aplicativos'] },
];

async function tabPolls(body, ctx, { isCurrent }) {
  mount(body, html`<form class="card block" data-pf novalidate style="margin-top:0">
    <h2>${icon('chart-column', { size: 22 })} Nova enquete</h2>
    <p class="muted small" style="margin-top:0">Pergunte à comunidade o que ela quer. Cada pessoa vota uma vez e o resultado aparece para todos.</p>
    <div class="field"><span class="label">Modelos prontos (toque para usar)</span>
      <div class="chip-row" data-tpl>${POLL_TEMPLATES.map((t, i) => html`<button class="chip-btn" type="button" data-i="${i}">${t.name}</button>`)}</div></div>
    <label class="field"><span class="label">Pergunta</span><input class="input" name="q" maxlength="140" placeholder="Ex.: Qual serviço está faltando na região?"></label>
    <div class="field"><span class="label">Opções (de 2 a 6)</span>
      <div class="stack" data-opts style="gap:8px"></div>
      <button class="btn btn-ghost btn-sm" type="button" data-add style="margin-top:8px">${icon('plus', { size: 18 })} Adicionar opção</button></div>
    <label class="field"><span class="label">Para quem aparece</span>
      <select class="input" name="com"><option value="">Todas as comunidades</option>${COMMUNITIES.map((c) => html`<option>${c}</option>`)}</select></label>
    <label class="field"><span class="label">Prazo</span>
      <select class="input" name="days"><option value="">Sem prazo (eu encerro)</option><option value="1">1 dia</option><option value="3">3 dias</option><option value="7" selected>7 dias</option><option value="30">30 dias</option></select></label>
    <label class="check-row"><input type="checkbox" name="notify"> <span>Avisar todo mundo no sininho</span></label>
    <button class="btn btn-primary btn-block" type="submit">${icon('send', { size: 20 })} Publicar enquete</button>
  </form>
  <h2 class="section-title" style="margin:20px 0 8px">Suas enquetes</h2>
  <div data-pl>${skeletonCards(2)}</div>`);

  const optsBox = $('[data-opts]', body), addBtn = $('[data-add]', body);
  const addOpt = (v = '') => {
    if ($$('[data-o]', optsBox).length >= 6) return;
    const d = document.createElement('div');
    d.innerHTML = '<input class="input" data-o maxlength="60" placeholder="Opção">';
    const input = d.firstChild; input.value = v; optsBox.appendChild(input);
    addBtn.hidden = $$('[data-o]', optsBox).length >= 6;
  };
  addOpt(); addOpt();
  const pf = $('[data-pf]', body);
  $('[data-tpl]', body).addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    const t = POLL_TEMPLATES[Number(b.dataset.i)];
    pf.q.value = t.q; optsBox.innerHTML = '';
    t.o.forEach((o) => addOpt(o)); while ($$('[data-o]', optsBox).length < 2) addOpt();
    pf.q.focus();
  });
  addBtn.addEventListener('click', () => { addOpt(); $$('[data-o]', optsBox).at(-1).focus(); });

  const list = $('[data-pl]', body);
  const load = async () => {
    const polls = await api.listPolls({ limit: 50 });
    if (!isCurrent()) return;
    mount(list, polls.length ? html`<div class="stack">${polls.map((p) => html`<div>
      ${pollCard(p, { admin: true })}
      <div class="row" style="gap:8px;margin-top:8px">
        <button class="btn btn-outline btn-sm" type="button" data-toggle="${p.id}" data-closed="${String(!p.is_open)}">${p.is_open ? 'Encerrar' : 'Reabrir'}</button>
        <button class="btn btn-danger btn-sm" type="button" data-del="${p.id}">${icon('trash-2', { size: 16 })} Apagar</button></div></div>`)}</div>`
      : emptyState({ iconName: 'chart-column', title: 'Nenhuma enquete ainda', text: 'Publique a primeira no formulário acima.' }));
    $$('[data-toggle]', list).forEach((b) => b.addEventListener('click', async () => {
      await withBusy(b, async () => {
        try { await api.adminSetPollClosed(b.dataset.toggle, b.dataset.closed !== 'true'); toast(b.dataset.closed === 'true' ? 'Enquete reaberta.' : 'Enquete encerrada.', 'success'); await load(); }
        catch (e) { toast(friendlyError(e), 'error'); }
      }, '…');
    }));
    $$('[data-del]', list).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog({ title: 'Apagar enquete?', message: 'Os votos também serão apagados. Não dá para desfazer.', confirmText: 'Apagar', danger: true }))) return;
      await withBusy(b, async () => {
        try { await api.adminDeletePoll(b.dataset.del); toast('Enquete apagada.', 'success'); await load(); }
        catch (e) { toast(friendlyError(e), 'error'); }
      }, '…');
    }));
  };
  load().catch((e) => { if (isCurrent()) mount(list, errorState(friendlyError(e))); });

  const f = $('[data-pf]', body);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const question = f.q.value.trim();
    const options = $$('[data-o]', f).map((i) => i.value.trim()).filter(Boolean);
    if (question.length < 5) { toast('Escreva a pergunta (mínimo 5 letras).', 'error'); f.q.focus(); return; }
    if (options.length < 2) { toast('Coloque pelo menos 2 opções.', 'error'); return; }
    if (f.notify.checked && !(await confirmDialog({ title: 'Avisar todo mundo?', message: 'A enquete vai chegar no sininho de todos os usuários. Não dá para desfazer o aviso.', confirmText: 'Publicar e avisar' }))) return;
    await withBusy($('button[type=submit]', f), async () => {
      try {
        await api.adminCreatePoll({ question, options, community: f.com.value, days: f.days.value ? Number(f.days.value) : null, notify: f.notify.checked });
        toast('Enquete publicada!', 'success');
        f.reset(); optsBox.innerHTML = ''; addOpt(); addOpt();
        await load();
      } catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Publicando…');
  });
}

// ---------------------------------------------------------------------
// Avisos: mandar notificação para todo mundo
// ---------------------------------------------------------------------
const BC_TEMPLATES = [
  { name: 'Bom fim de semana', title: 'Bom fim de semana!', body: 'Obrigado por fazer parte da nossa comunidade. Boa semana a todos!', link: '#/', audience: 'todos' },
  { name: 'Dê sua opinião', title: 'Sua opinião conta!', body: 'Tem enquete nova esperando o seu voto. Leva só um toque.', link: '#/', audience: 'todos' },
  { name: 'Atualize seu perfil', title: 'Atualize seu perfil', body: 'Perfil completo, com fotos dos trabalhos, aparece mais e recebe mais contatos.', link: '#/minha-conta', audience: 'profissionais' },
  { name: 'Convite para clientes', title: 'Precisando de um profissional?', body: 'Busque pedreiro, eletricista, diarista e mais, todos da sua comunidade.', link: '#/buscar', audience: 'clientes' },
  { name: 'Feriado', title: 'Aviso de feriado', body: 'Neste feriado, combine o horário direto com o profissional pelo WhatsApp.', link: '#/', audience: 'todos' },
];

async function tabBroadcast(body) {
  mount(body, html`<form class="card block" data-bc novalidate style="margin-top:0">
    <h2>${icon('megaphone', { size: 22 })} Mandar um aviso</h2>
    <p class="muted small" style="margin-top:0">Chega no sininho de todos e, para quem ligou os avisos, também na tela do celular.</p>
    <label class="field"><span class="label">Para quem</span>
      <select class="input" name="audience"><option value="todos">Todo mundo</option><option value="profissionais">Só profissionais aprovados</option><option value="clientes">Só clientes</option></select></label>
    <label class="field"><span class="label">Título</span><input class="input" name="title" maxlength="120" placeholder="Ex.: Novidade no Conecta Manaus!"></label>
    <label class="field"><span class="label">Mensagem</span><textarea class="input" name="body" rows="3" maxlength="300" placeholder="Ex.: Agora você pode seguir profissionais e ver as publicações no feed."></textarea></label>
    <label class="field"><span class="label">Ao tocar, abrir</span>
      <select class="input" name="link"><option value="#/">Página inicial</option><option value="#/feed">Feed</option><option value="#/buscar">Buscar profissionais</option>
        <option value="#/cadastrar">Cadastre seu serviço</option><option value="#/vip">Área VIP</option><option value="#/minha-conta">Minha conta</option></select></label>
    <label class="field"><span class="label">Quando enviar</span>
      <select class="input" name="when"><option value="now">Agora</option><option value="later">Agendar para depois</option></select></label>
    <label class="field" data-when hidden><span class="label">Data e hora do envio</span><input class="input" type="datetime-local" name="at"></label>
    <button class="btn btn-primary btn-block" type="submit">${icon('send', { size: 20 })} <span data-sendlabel>Enviar aviso</span></button>
  </form>
  <h2 class="section-title" style="margin:20px 0 8px">${icon('clock', { size: 20 })} Avisos agendados</h2>
  <div data-sched><p class="muted">Carregando…</p></div>
  <h3 style="margin:18px 0 8px">Modelos prontos</h3>
  <div class="chip-row" data-atpl>${BC_TEMPLATES.map((t, i) => html`<button class="chip-btn" type="button" data-i="${i}">${t.name}</button>`)}</div>`);
  const f = $('[data-bc]', body);
  const schedBox = $('[data-sched]', body);
  const loadSched = async () => {
    try {
      const rows = await api.adminListScheduled();
      mount(schedBox, rows.length ? html`<div class="stack">${rows.map((r) => html`<div class="card block sched-item" style="margin:0">
        <div><b>${r.title}</b><br><span class="muted small">${r.sent_at ? `Enviado em ${new Date(r.sent_at).toLocaleString('pt-BR')} para ${r.sent_count}` : `Sai em ${new Date(r.send_at).toLocaleString('pt-BR')}`} • ${r.audience}</span></div>
        ${r.sent_at ? '' : html`<button class="btn btn-danger-outline btn-sm" type="button" data-cancel="${r.id}">${icon('trash-2', { size: 18 })} Cancelar</button>`}</div>`)}</div>`
        : html`<p class="muted">Nenhum aviso agendado.</p>`);
    } catch { mount(schedBox, html`<p class="muted">Não foi possível carregar.</p>`); }
  };
  loadSched();
  schedBox.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cancel]'); if (!b) return;
    if (!(await confirmDialog({ title: 'Cancelar este aviso?', message: 'Ele não será enviado.', confirmText: 'Cancelar aviso' }))) return;
    try { await api.adminCancelScheduled(b.dataset.cancel); toast('Aviso cancelado.', 'success'); loadSched(); } catch (er) { toast(friendlyError(er), 'error'); }
  });
  f.when.addEventListener('change', () => {
    const later = f.when.value === 'later';
    const wh = $('[data-when]', body); if (wh) wh.hidden = !later;
    const sl = $('[data-sendlabel]', body); if (sl) sl.textContent = later ? 'Agendar aviso' : 'Enviar aviso';
    if (later && !f.at.value) { const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0); f.at.value = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
  });
  $('[data-atpl]', body).addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    const t = BC_TEMPLATES[Number(b.dataset.i)];
    f.title.value = t.title; f.body.value = t.body; f.link.value = t.link; f.audience.value = t.audience; f.title.focus();
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = f.title.value.trim(), text = f.body.value.trim();
    if (title.length < 3) { toast('Escreva um título.', 'error'); f.title.focus(); return; }
    if (f.when.value === 'later') {
      const at = f.at.value ? new Date(f.at.value) : null;
      if (!at || at <= new Date()) { toast('Escolha um horário no futuro.', 'error'); f.at.focus(); return; }
      await withBusy($('button[type=submit]', f), async () => {
        try {
          await api.adminScheduleBroadcast({ title, body: text, link: f.link.value, audience: f.audience.value, sendAt: at.toISOString() });
          toast(`Aviso agendado para ${at.toLocaleString('pt-BR')}.`, 'success'); f.reset(); f.when.dispatchEvent(new Event('change')); loadSched();
        } catch (er) { toast(friendlyError(er), 'error'); }
      }, 'Agendando…');
      return;
    }
    const who = f.audience.options[f.audience.selectedIndex].text.toLowerCase();
    if (!(await confirmDialog({ title: 'Enviar aviso?', message: `“${title}” vai para ${who}. Não dá para desfazer.`, confirmText: 'Enviar' }))) return;
    await withBusy($('button[type=submit]', f), async () => {
      try { const n = await api.adminBroadcast({ title, body: text, link: f.link.value, audience: f.audience.value }); toast(`Aviso enviado para ${n} ${n === 1 ? 'pessoa' : 'pessoas'}.`, 'success'); f.reset(); }
      catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Enviando…');
  });
}

// ---------------------------------------------------------------------
// Segurança: verificação em 2 etapas, eventos suspeitos, auditoria e backups
// ---------------------------------------------------------------------
const EVENT_LABEL = {
  acesso_admin_negado: 'Tentou usar função de administrador sem permissão',
  tentativa_alterar_campos_protegidos: 'Tentou se aprovar, se destacar ou se dar VIP pelo navegador',
  codigo_2etapas_errado: 'Errou o código de 2 etapas 5 vezes', codigo_whatsapp_errado: 'Errou o código de 2 etapas 5 vezes',
  codigos_demais: 'Pediu códigos de 2 etapas demais', codigos_whatsapp_demais: 'Pediu códigos de 2 etapas demais',
};
const AUDIT_LABEL = (a) => ({
  admin_acesso: 'Abriu o app administrativo', admin_2etapas_ligada: 'Ligou a verificação em 2 etapas',
  admin_2etapas_email: 'Ligou as 2 etapas por e-mail', admin_2etapas_whatsapp: 'Ligou as 2 etapas pelo WhatsApp',
  profissional_alterado: 'Alterou profissional', profissional_excluido: 'Excluiu profissional',
  conteudo_apagado_moderacao: 'Apagou conteúdo (moderação)', denuncia_resolved: 'Resolveu denúncia', denuncia_dismissed: 'Descartou denúncia', denuncia_open: 'Reabriu denúncia',
  vip_pagamento_paid: 'Pagamento VIP confirmado', vip_pagamento_failed: 'Pagamento VIP não concluído',
  insert_banned_users: 'Suspendeu conta', delete_banned_users: 'Reativou conta', update_vip_plans: 'Alterou plano VIP',
  insert_admins: 'Novo administrador', delete_admins: 'Removeu administrador', update_admins: 'Alterou administrador',
}[a] ?? a.replace(/_/g, ' '));

async function tabSecurity(body, ctx, { isCurrent }) {
  const [status, log, factor] = await Promise.all([api.adminSecurityStatus(), api.adminSecurityLog().catch(() => null), api.mfaVerifiedFactor().catch(() => null)]);
  let backups = []; let backupErr = null;
  try { backups = await api.listBackups(); } catch (e) { backupErr = e; }
  if (!isCurrent()) return;
  const fmt = (d) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const kb = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const mfaOn = status?.mfa_required;
  mount(body, html`
    <section class="card block sec-card ${mfaOn ? 'ok' : 'warn'}" style="margin-top:0">
      <h2>${icon('key-round', { size: 22 })} Verificação em 2 etapas</h2>
      ${mfaOn ? html`<p style="margin:0"><b>Ligada ${{ email: html`por e-mail (${status.email})`, whatsapp: html`pelo WhatsApp ${status.whatsapp}` }[status.method] ?? 'pelo app autenticador'}.</b>
          Para entrar como administrador é preciso a senha <b>e</b> o código de 6 números${{ email: ' que chega no seu e-mail', whatsapp: ' que chega no seu WhatsApp' }[status.method] ?? ' do app autenticador'}.
          Mesmo que alguém descubra sua senha, não consegue mexer no painel.</p>
        <p class="muted small" style="margin:8px 0 0">Perdeu o acesso? Veja “Recuperação de acesso” no arquivo SEGURANCA.md do projeto.</p>
        ${status.method !== 'email' ? html`<div data-em style="margin-top:12px"><button class="btn btn-outline btn-sm" type="button" data-em-start>${icon('mail', { size: 18 })} Receber o código por e-mail</button></div>` : ''}
        <div data-wa style="margin-top:8px"><button class="btn btn-ghost btn-sm" type="button" data-wa-start>${status.method === 'whatsapp' ? 'Trocar número do WhatsApp' : 'Receber o código pelo WhatsApp'}</button></div>`
      : html`<p style="margin:0 0 10px"><b>Desligada — recomendamos ligar agora.</b> Hoje basta a senha para entrar no painel. Com 2 etapas, a cada login chega um código no seu <b>e-mail</b> (${status.email}) e só com ele dá para entrar.</p>
        <div data-em><button class="btn btn-primary" type="button" data-em-start>${icon('mail', { size: 20 })} Ativar por e-mail</button></div>
        <div data-wa style="margin-top:12px"><button class="btn btn-ghost btn-sm" type="button" data-wa-start>Usar WhatsApp</button></div>
        <div data-mfa style="margin-top:4px"><button class="btn btn-ghost btn-sm" type="button" data-mfa-start>Prefiro usar um app autenticador</button></div>`}
    </section>

    <section class="card block">
      <h2>${icon('triangle-alert', { size: 22 })} Tentativas suspeitas <span class="pill ${log?.events_24h ? 'danger' : ''}">${log?.events_24h ?? 0} nas últimas 24 h</span></h2>
      ${log?.events?.length ? html`<ul class="sec-list">${log.events.slice(0, 40).map((e) => html`<li>
          <b>${EVENT_LABEL[e.kind] ?? e.kind}</b>
          <span class="muted small">${fmt(e.at)} • ${e.user_name ?? 'visitante'}${e.user_email ? ` (${e.user_email})` : ''}${e.ip ? ` • IP ${e.ip}` : ''}</span>
          ${e.details?.funcao ? html`<span class="muted small">função: ${e.details.funcao}${e.details.motivo ? ' — ' + e.details.motivo : ''}</span>` : ''}</li>`)}</ul>`
        : html`<p class="muted" style="margin:0">Nenhuma tentativa suspeita registrada.</p>`}
      <p class="muted small" style="margin:10px 0 0">Você recebe um aviso no celular quando algo assim acontece (no máximo 1 por hora).</p>
    </section>

    <section class="card block">
      <h2>${icon('clipboard-list', { size: 22 })} Registro de ações administrativas</h2>
      <p class="muted small" style="margin-top:0">Ninguém consegue apagar ou alterar este registro pelo app — nem o administrador.</p>
      ${log?.audit?.length ? html`<ul class="sec-list">${log.audit.slice(0, 60).map((a) => html`<li>
          <b>${AUDIT_LABEL(a.action)}</b>${a.details?.nome ? html` — ${a.details.nome}` : ''}
          <span class="muted small">${fmt(a.at)} • ${a.actor_name ?? 'sistema'}${a.ip ? ` • IP ${a.ip}` : ''}</span></li>`)}</ul>`
        : html`<p class="muted" style="margin:0">Nada registrado ainda.</p>`}
    </section>

    <section class="card block">
      <h2>${icon('download', { size: 22 })} Backups</h2>
      <p class="muted small" style="margin-top:0">Uma cópia de todos os dados é feita <b>todo dia às 3h</b> e guardada em um armazenamento privado por 30 dias. Só administradores podem baixar.</p>
      <button class="btn btn-outline btn-sm" type="button" data-backup-now>${icon('refresh-cw', { size: 18 })} Fazer backup agora</button>
      ${backupErr ? html`<p class="muted small">Não foi possível listar os backups: ${friendlyError(backupErr)}</p>`
        : backups.length ? html`<ul class="pay-list" style="margin-top:12px">${backups.map((b) => html`<li><span>${fmt(b.created_at)}</span>
            <span class="muted small">${kb(b.metadata?.size ?? 0)}</span>
            <button class="btn btn-ghost btn-sm" type="button" data-dl="${b.name}">${icon('download', { size: 16 })} Baixar</button></li>`)}</ul>`
        : html`<p class="muted small">Ainda não há backups. O primeiro sai hoje de madrugada, ou toque em “Fazer backup agora”.</p>`}
    </section>`);

  $('[data-em-start]', body)?.addEventListener('click', async (e) => {
    const box = $('[data-em]', body);
    await withBusy(e.currentTarget, async () => {
      try {
        const r = await api.emailSendCode();
        mount(box, html`<p style="margin:0 0 8px">Código enviado para <b>${r?.sent_to ?? status.email}</b> (veja também o spam). Digite aqui:</p>
          <form class="row" data-em-code novalidate style="align-items:center">
            <input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="max-width:160px;font-size:1.4rem;letter-spacing:.3em;text-align:center">
            <button class="btn btn-primary" type="submit">Confirmar e ligar</button></form>`);
        const cf = $('[data-em-code]', box); cf.code.focus();
        cf.addEventListener('submit', async (e2) => {
          e2.preventDefault();
          await withBusy($('button', cf), async () => {
            try { await api.waVerify(cf.code.value); toast('Verificação em 2 etapas por e-mail ligada!', 'success'); window.dispatchEvent(new Event('admin-security-changed')); ctx.rerender(); }
            catch (er) { toast(er.message || friendlyError(er), 'error'); cf.code.select(); }
          });
        });
      } catch (er) { toast(er.message || friendlyError(er), 'error'); }
    }, 'Mandando…');
  });
  $('[data-wa-start]', body)?.addEventListener('click', () => {
    const box = $('[data-wa]', body);
    mount(box, html`<form class="stack" data-wa-phone novalidate style="gap:8px">
        <label class="label" for="wa-phone">Seu número de WhatsApp (com DDD)</label>
        <div class="row" style="align-items:center">
          <input class="input" id="wa-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="(92) 99123-4567" style="max-width:220px">
          <button class="btn btn-primary" type="submit">${icon('message-circle', { size: 18 })} Mandar código</button></div>
        <span class="muted small">Vai chegar uma mensagem do Conecta Manaus com um código de 6 números.</span></form>`);
    const pf = $('[data-wa-phone]', box); pf.phone.focus();
    pf.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      await withBusy($('button', pf), async () => {
        try {
          const r = await api.waSendCode(pf.phone.value);
          mount(box, html`<p style="margin:0 0 8px">Código enviado para <b>${r?.sent_to ?? 'seu WhatsApp'}</b>. Digite aqui:</p>
            <form class="row" data-wa-code novalidate style="align-items:center">
              <input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="max-width:160px;font-size:1.4rem;letter-spacing:.3em;text-align:center">
              <button class="btn btn-primary" type="submit">Confirmar e ligar</button></form>`);
          const cf = $('[data-wa-code]', box); cf.code.focus();
          cf.addEventListener('submit', async (e2) => {
            e2.preventDefault();
            await withBusy($('button', cf), async () => {
              try { await api.waVerify(cf.code.value); toast('Verificação em 2 etapas pelo WhatsApp ligada!', 'success'); window.dispatchEvent(new Event('admin-security-changed')); ctx.rerender(); }
              catch (er) { toast(er.message || friendlyError(er), 'error'); cf.code.select(); }
            });
          });
        } catch (er) { toast(er.message || friendlyError(er), 'error'); }
      }, 'Mandando…');
    });
  });
  $('[data-mfa-start]', body)?.addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        const f = await api.mfaEnroll();
        const box = $('[data-mfa]', body);
        mount(box, html`<ol class="mfa-steps">
            <li>Abra o app autenticador e toque em <b>+</b> → <b>Ler código QR</b>.</li>
            <li>Aponte para este código: <div class="mfa-qr"><img src="${f.totp.qr_code}" alt="Código QR para o app autenticador" width="190" height="190"></div>
              <span class="muted small">Sem câmera? Digite a chave: <code class="mfa-secret">${f.totp.secret}</code></span></li>
            <li>Digite o código de 6 números que aparece no app:</li></ol>
          <form class="row" data-mfa-form novalidate style="align-items:center">
            <input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="max-width:160px;font-size:1.4rem;letter-spacing:.3em;text-align:center">
            <button class="btn btn-primary" type="submit">Confirmar e ligar</button></form>`);
        const form = $('[data-mfa-form]', body); form.code.focus();
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          await withBusy($('button', form), async () => {
            try {
              await api.mfaVerify(f.id, form.code.value);
              await api.adminRequireMfa();
              toast('Verificação em 2 etapas ligada!', 'success'); window.dispatchEvent(new Event('admin-security-changed'));
              ctx.rerender();
            } catch (er) { toast(/invalid|expired|código/i.test(String(er?.message)) ? 'Código errado ou vencido. Tente o código novo do app.' : friendlyError(er), 'error'); }
          });
        });
      } catch (er) { toast(friendlyError(er), 'error'); }
    });
  });
  $('[data-backup-now]', body).addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try { const r = await api.runBackupNow(); toast(`Backup feito (${kb(r.bytes)}).`, 'success'); ctx.rerender(); }
      catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Fazendo backup…');
  });
  body.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', async () => {
    try { location.href = await api.backupDownloadUrl(b.dataset.dl); } catch (er) { toast(friendlyError(er), 'error'); }
  }));
}


// ---------------------------------------------------------------------
// Profissional da semana (escolhido por você; sem escolha, o app calcula sozinho)
// ---------------------------------------------------------------------
async function tabSpotlight(body, ctx, { isCurrent }) {
  const [cur, workers] = await Promise.all([api.adminCurrentSpotlight(), api.adminListWorkers({ status: 'approved', limit: 500 })]);
  if (!isCurrent()) return;
  const curW = cur ? workers.find((w) => w.id === cur.worker_id) : null;
  mount(body, html`
    ${cur ? html`<div class="card block" style="margin-top:0"><h2>${icon('star', { size: 22 })} Em destaque agora</h2>
      <p style="margin:0"><b>${curW?.full_name ?? 'Profissional'}</b> — até ${new Date(cur.ends_at).toLocaleDateString('pt-BR')}</p>
      <p class="muted" style="margin:6px 0 12px">“${cur.blurb}”</p>
      <button class="btn btn-outline" type="button" data-clear>Tirar do destaque</button></div>`
      : html`<div class="alert"><div><strong>Nenhum profissional escolhido.</strong><p>Enquanto isso, o app mostra automaticamente quem mais se destacou na semana.</p></div></div>`}
    <form class="card block" data-sp novalidate>
      <h2>Escolher o profissional da semana</h2>
      <label class="field"><span class="label">Profissional</span>
        <select class="input" name="w"><option value="">Escolha…</option>${workers.map((w) => html`<option value="${w.id}">${w.full_name} — ${w.profession} (${w.community})</option>`)}</select></label>
      <label class="field"><span class="label">Frase de apresentação</span>
        <textarea class="input" name="blurb" rows="3" maxlength="200" placeholder="Ex.: Atende rápido, com capricho e preço justo. Vale conferir!"></textarea></label>
      <label class="field"><span class="label">Por quantos dias</span>
        <select class="input" name="days"><option value="3">3 dias</option><option value="7" selected>7 dias</option><option value="14">14 dias</option></select></label>
      <label class="check-row"><input type="checkbox" name="notify"> <span>Avisar todo mundo no sininho</span></label>
      <button class="btn btn-primary btn-block" type="submit">${icon('star', { size: 20 })} Destacar</button>
    </form>`);
  $('[data-clear]', body)?.addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => { try { await api.adminClearSpotlight(); toast('Destaque removido.', 'success'); ctx.rerender(); } catch (er) { toast(friendlyError(er), 'error'); } });
  });
  const f = $('[data-sp]', body);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!f.w.value) { toast('Escolha um profissional.', 'error'); return; }
    if (f.blurb.value.trim().length < 5) { toast('Escreva uma frase de apresentação.', 'error'); f.blurb.focus(); return; }
    await withBusy($('button[type=submit]', f), async () => {
      try {
        await api.adminSetSpotlight({ workerId: f.w.value, blurb: f.blurb.value.trim(), days: Number(f.days.value), notify: f.notify.checked });
        toast('Profissional da semana definido.', 'success'); ctx.rerender();
      } catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Salvando…');
  });
}

// ---------------------------------------------------------------------
// Sugestões da comunidade
// ---------------------------------------------------------------------
const SUG_KIND = { ideia: 'Ideia', problema: 'Problema', elogio: 'Elogio' };
async function tabSuggestions(body, ctx, { isCurrent }) {
  let filter = 'new';
  mount(body, html`<div class="toolbar"><label class="sr-only" for="sg-st">Mostrar</label>
    <select class="input" id="sg-st" style="max-width:240px"><option value="new">Novas</option><option value="read">Lidas</option><option value="done">Resolvidas</option><option value="">Todas</option></select></div>
    <div data-list>${skeletonCards(2)}</div>`);
  const list = $('[data-list]', body);
  const load = async () => {
    try {
      const rows = await api.adminListSuggestions(filter || null);
      if (!isCurrent()) return;
      mount(list, rows.length ? html`<div class="stack">${rows.map((r) => html`<article class="card block sug-item" style="margin:0">
        <div class="sug-head"><span><span class="pill ${r.kind === 'problema' ? 'danger' : r.kind === 'elogio' ? '' : 'blue'}">${SUG_KIND[r.kind] ?? r.kind}</span> <b>${r.author}</b></span><span class="muted small">${timeAgo(r.created_at)}</span></div>
        <p>${r.body}</p>
        <div class="row" style="gap:8px">
          ${r.status === 'new' ? html`<button class="btn btn-outline btn-sm" type="button" data-id="${r.id}" data-st="read">Marcar como lida</button>` : ''}
          ${r.status !== 'done' ? html`<button class="btn btn-primary btn-sm" type="button" data-id="${r.id}" data-st="done">${icon('check', { size: 18 })} Resolvida</button>` : html`<button class="btn btn-ghost btn-sm" type="button" data-id="${r.id}" data-st="new">Reabrir</button>`}
        </div></article>`)}</div>`
        : emptyState({ iconName: 'message-square', title: 'Nenhuma sugestão aqui', text: 'Quando alguém escrever pela caixa de sugestões do site, aparece nesta lista.' }));
    } catch (e) { mount(list, errorState(friendlyError(e))); $('[data-retry]', list)?.addEventListener('click', load); }
  };
  $('#sg-st', body).addEventListener('change', (e) => { filter = e.target.value; load(); });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-st]'); if (!b) return;
    await withBusy(b, async () => { try { await api.adminSetSuggestion(b.dataset.id, b.dataset.st); load(); } catch (er) { toast(friendlyError(er), 'error'); } });
  });
  await load();
}


// ---------------------------------------------------------------------
// Novidades: todo mundo já segue o administrador; cada novidade vira aviso no sininho
// ---------------------------------------------------------------------
async function tabNews(body, ctx, { isCurrent }) {
  mount(body, html`<form class="card block" data-nf novalidate style="margin-top:0">
    <h2>${icon('megaphone', { size: 22 })} Postar uma novidade</h2>
    <p class="muted small" style="margin-top:0">Todo mundo já segue você. Ao postar, a novidade aparece no site e cai no sininho (e no celular, para quem ligou os avisos). Quem preferir pode deixar de seguir.</p>
    <label class="field"><span class="label">Título</span><input class="input" name="title" maxlength="120" placeholder="Ex.: Chegou o Mural de vagas!"></label>
    <label class="field"><span class="label">Texto</span><textarea class="input" name="body" rows="4" maxlength="1500" placeholder="Conte a novidade com suas palavras."></textarea></label>
    <label class="field"><span class="label">Ao tocar, abrir</span>
      <select class="input" name="link"><option value="">Só a página de novidades</option><option value="#/">Página inicial</option><option value="#/feed">Feed</option><option value="#/enquetes">Enquetes</option><option value="#/mural">Mural</option><option value="#/buscar">Buscar profissionais</option><option value="#/vip">Área VIP</option></select></label>
    <button class="btn btn-primary btn-block" type="submit">${icon('send', { size: 20 })} Postar e avisar todo mundo</button>
  </form>
  <h2 class="section-title" style="margin:20px 0 8px">Novidades já postadas</h2>
  <div data-nl>${skeletonCards(2)}</div>`);
  const list = $('[data-nl]', body);
  const load = async () => {
    try {
      const rows = await api.listNews(50);
      if (!isCurrent()) return;
      mount(list, rows.length ? html`<div class="stack">${rows.map((n) => html`<article class="card block news-item" style="margin:0">
        <h3>${n.title}</h3>${n.body ? html`<p>${n.body}</p>` : ''}
        <div class="row" style="gap:8px;justify-content:space-between"><span class="muted small">${timeAgo(n.created_at)}</span>
          <button class="btn btn-danger-outline btn-sm" type="button" data-del="${n.id}">${icon('trash-2', { size: 18 })} Apagar</button></div></article>`)}</div>`
        : html`<p class="muted">Nada postado ainda.</p>`);
    } catch (e) { mount(list, errorState(friendlyError(e))); }
  };
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!(await confirmDialog({ title: 'Apagar esta novidade?', message: 'Ela some do site. Os avisos já enviados continuam no sininho.', confirmText: 'Apagar' }))) return;
    try { await api.adminDeleteNews(b.dataset.del); toast('Novidade apagada.', 'success'); load(); } catch (er) { toast(friendlyError(er), 'error'); }
  });
  const f = $('[data-nf]', body);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = f.title.value.trim();
    if (title.length < 3) { toast('Escreva um título.', 'error'); f.title.focus(); return; }
    if (!(await confirmDialog({ title: 'Postar e avisar todo mundo?', message: `“${title}” vai aparecer no site e no sininho de todos os seguidores.`, confirmText: 'Postar' }))) return;
    await withBusy($('button[type=submit]', f), async () => {
      try { const n = await api.adminPostNews({ title, body: f.body.value.trim(), link: f.link.value }); toast(`Novidade postada. Aviso enviado para ${n} ${n === 1 ? 'pessoa' : 'pessoas'}.`, 'success'); f.reset(); load(); }
      catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Postando…');
  });
  await load();
}
