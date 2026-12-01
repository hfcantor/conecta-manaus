// Minha conta: status do cadastro, estatísticas, editar, excluir, sair.
import { isAndroidApp } from '../platform.js';
import { html, icon, avatar, mount, $, toast, withBusy, confirmDialog, errorState } from '../ui.js';
import * as api from '../api.js';
import { renderAuthCard } from './auth.js';
import { statusPill } from '../components.js';
import { friendlyError, firstName } from '../utils.js';
import { renderPushCard } from './notifications.js';
import { vipBadge } from '../social.js';
import { achievementsCard } from '../achievements.js';

export async function accountView({ el, ctx, isCurrent }) {
  const { user } = ctx.state;
  if (!user) {
    mount(el, html`<div class="container"><div data-auth></div></div>`);
    renderAuthCard($('[data-auth]', el), {
      mode: 'login', title: 'Minha conta', intro: 'Entre para ver ou editar o seu cadastro.',
      onAuthed: () => ctx.rerender(),
    });
    return;
  }
  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  let worker, stats = null, profile = null, ach = null;
  try {
    worker = await api.getMyWorker(user.id);
    if (worker) { stats = await api.getMyStats(); if (worker.status === 'approved') ach = await api.workerAchievements(worker.id); }
    else profile = await api.getMyProfile(user.id).catch(() => null);
  } catch (e) {
    if (!isCurrent()) return;
    mount(el, html`<div class="container">${errorState(friendlyError(e))}</div>`);
    $('[data-retry]', el)?.addEventListener('click', () => ctx.rerender());
    return;
  }
  if (!isCurrent()) return;

  const logoutBtn = html`<button class="btn btn-ghost" type="button" data-logout>${icon('log-out', { size: 20 })} Sair da conta</button>`;
  const adminLink = ctx.state.admin ? html`<a class="btn btn-navy btn-sm" href="${window.PLANALTO_CONFIG?.ADMIN_APP_URL || '#'}" target="_blank" rel="noopener">${icon('layout-dashboard', { size: 18 })} Abrir o app administrativo</a>` : '';

  if (!worker) {
    mount(el, html`<div class="container route-enter"><div class="page-head"><h1>Minha conta</h1><p class="muted">${user.email}</p></div>
      <div class="card status-card">
        <div class="status-big"><span class="status-ico approved">${icon('user-round-plus', { size: 28 })}</span>
          <div><h2 style="margin:0">Você também trabalha em Manaus?</h2><p class="muted" style="margin:0">Cadastre seu serviço para aparecer nas buscas e publicar no feed. Leva poucos minutos e é grátis.</p></div></div>
        <a class="btn btn-primary btn-xl" href="#/cadastrar">CADASTRAR MEU SERVIÇO</a>
      </div>
      <div class="row" style="margin-top:14px">${adminLink}${logoutBtn}</div></div>`);
  } else {
    const s = worker.status;
    const msg = {
      pending: ['Aguardando aprovação', 'Nossa equipe está conferindo seu cadastro. Quando for aprovado, seu perfil aparece para todos. Não precisa fazer mais nada.'],
      approved: ['Seu perfil está no ar!', 'Clientes de toda Manaus já podem encontrar você e chamar no WhatsApp.'],
      rejected: ['Seu cadastro não foi aprovado', worker.rejection_reason ? `Motivo: ${worker.rejection_reason}. Corrija as informações e envie de novo.` : 'Corrija as informações e envie de novo.'],
    }[s];
    mount(el, html`<div class="container route-enter">
      <div class="page-head"><h1>Olá, ${firstName(worker.full_name)}!</h1><p class="muted">${user.email}</p></div>
      <div class="card status-card">
        <div class="status-big"><span class="status-ico ${s}">${icon(s === 'approved' ? 'circle-check' : s === 'pending' ? 'clock' : 'circle-x', { size: 30 })}</span>
          <div><div>${statusPill(s)}</div><h2 style="margin:6px 0 0">${msg[0]}</h2></div></div>
        <p class="muted" style="margin:0">${msg[1]}</p>
        <div class="row">
          <a class="btn btn-primary" href="#/cadastrar">${icon('pencil', { size: 20 })} ${s === 'rejected' ? 'Corrigir e reenviar' : 'Editar meu cadastro'}</a>
          <a class="btn btn-outline" href="#/profissional/${worker.id}">${icon('eye', { size: 20 })} Ver meu perfil</a>
        </div>
      </div>
      ${s === 'approved' && stats ? html`<section class="card block" aria-labelledby="h-st"><h2 id="h-st">${icon('chart-column', { size: 22 })} Últimos 30 dias</h2>
        <div class="stat-row"><div class="stat"><b>${stats.profile_views_30d ?? 0}</b><span>pessoas viram seu perfil</span></div>
        <div class="stat"><b>${stats.whatsapp_clicks_30d ?? 0}</b><span>chamaram no WhatsApp</span></div></div></section>` : ''}
      ${achievementsCard(ach)}
      <section class="card block"><h2>${icon('user-cog', { size: 22 })} Meus dados</h2>
        <div class="row" style="align-items:center">${avatar(worker.full_name, api.photoUrl(worker.photo_path), 64)}
          <div style="flex:1;min-width:180px"><b>${worker.full_name}</b><br><span class="muted">${worker.profession} • ${worker.community}</span></div></div></section>
      <div class="row" style="margin-top:14px">${adminLink}${logoutBtn}
        <button class="btn btn-danger-outline btn-sm" type="button" data-delete>${icon('trash-2', { size: 18 })} Excluir meu cadastro</button></div>
    </div>`);
    $('[data-delete]', el).addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const ok = await confirmDialog({
        title: 'Excluir meu cadastro?',
        message: 'Seu perfil e suas fotos serão apagados para sempre. Você poderá se cadastrar de novo depois.',
        confirmText: 'Sim, excluir', danger: true,
      });
      if (!ok) return;
      await withBusy(btn, async () => {
        try { await api.deleteWorker(worker); toast('Cadastro excluído.', 'success'); ctx.rerender(); }
        catch (er) { toast(friendlyError(er), 'error'); }
      });
    });
  }
  // ----- v2: atalhos, nome do cliente, VIP e avisos -----
  const vipOn = worker?.vip_until && new Date(worker.vip_until) > new Date();
  $('.page-head', el).insertAdjacentHTML('afterend', html`<nav class="quick-links" aria-label="Atalhos">
      <a href="#/mensagens">${icon('messages-square', { size: 22 })}<span>Mensagens</span></a>
      <a href="#/notificacoes">${icon('bell', { size: 22 })}<span>Notificações</span></a>
      <a href="#/feed?ver=seguindo">${icon('newspaper', { size: 22 })}<span>Quem eu sigo</span></a>
      ${worker ? html`<a href="#/vip" class="gold">${icon('crown', { size: 22 })}<span>Área VIP</span></a>` : ''}
      <a href="#/indicar">${icon('gift', { size: 22 })}<span>Indicar</span></a>
    </nav>`.s);
  const extra = html`
    ${worker?.status === 'approved' ? html`<section class="card block vip-card ${vipOn ? 'on' : ''}">
      <h2>${icon('crown', { size: 22 })} Área VIP ${vipOn ? vipBadge({ small: true }) : ''}</h2>
      <p class="muted" style="margin:0 0 12px">${vipOn
        ? html`Seu VIP vai até <b>${new Date(worker.vip_until).toLocaleDateString('pt-BR')}</b>. Seu perfil aparece primeiro nas buscas.`
        : 'Apareça primeiro nas buscas, ganhe o selo VIP e entre na vitrine da página inicial.'}</p>
      <a class="btn ${vipOn ? 'btn-outline' : 'btn-primary'}" href="#/vip">${isAndroidApp ? 'Ver Área VIP' : vipOn ? 'Renovar VIP' : 'Conhecer os planos'}</a></section>` : ''}
    ${worker ? '' : html`<section class="card block"><h2>${icon('user-round', { size: 22 })} Seu nome</h2>
      <p class="muted small" style="margin:0 0 10px">Aparece nas suas avaliações, comentários e mensagens.</p>
      <form class="row" data-name-form novalidate style="align-items:flex-start">
        <input class="input" name="name" maxlength="60" autocomplete="name" placeholder="Seu nome" value="${profile?.display_name ?? ''}" style="flex:1;min-width:180px">
        <button class="btn btn-primary" type="submit">Salvar</button></form></section>`}
    <a class="card block ref-banner" href="#/indicar"><span class="ref-banner-ico">${icon('gift', { size: 24 })}</span>
      <span><b>Indique e ganhe VIP grátis</b><span class="muted small">A cada 5 profissionais que você trouxer e forem aprovados, você ganha 1 semana de destaque.</span></span></a>
    <section class="card block"><h2>${icon('bell', { size: 22 })} Avisos no celular</h2><div data-push-box></div></section>
    <section class="card block"><h2>${icon('ban', { size: 22 })} Pessoas bloqueadas</h2><div data-blocks><span class="spinner" role="status" aria-label="Carregando"></span></div></section>
    <p class="center small muted" style="margin-top:14px"><a href="termos.html">Termos de Uso</a> • <a href="privacidade.html">Política de Privacidade</a></p>`;
  $('.container', el).insertAdjacentHTML('beforeend', extra.s);
  renderPushCard($('[data-push-box]', el), ctx);
  const drawBlocks = async () => {
    const box = $('[data-blocks]', el); if (!box) return;
    let rows = [];
    try { rows = await api.myBlocks(); } catch { /* mostra vazio */ }
    if (!rows.length) { mount(box, html`<p class="muted small" style="margin:0">Você não bloqueou ninguém. Para bloquear, use o botão ${icon('flag', { size: 14 })} em uma publicação, comentário, avaliação ou conversa.</p>`); return; }
    mount(box, html`<ul class="pay-list">${rows.map((b) => html`<li>${avatar(b.name, api.photoUrl(b.photo_path), 36)}<span>${b.name}</span>
      <button class="btn btn-outline btn-sm" type="button" data-unblock="${b.blocked_id}">Desbloquear</button></li>`)}</ul>`);
    box.querySelectorAll('[data-unblock]').forEach((btn) => btn.addEventListener('click', async () => {
      await withBusy(btn, async () => {
        try { await api.unblock(btn.dataset.unblock); toast('Desbloqueado.', 'success'); drawBlocks(); } catch (er) { toast(friendlyError(er), 'error'); }
      });
    }));
  };
  drawBlocks();
  $('[data-name-form]', el)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = e.target.name.value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) { toast('Digite seu nome.', 'error'); return; }
    await withBusy($('button', e.target), async () => {
      try { await api.saveMyProfile(user.id, name); ctx.state.hasName = true; toast('Nome salvo!', 'success'); }
      catch (er) { toast(friendlyError(er), 'error'); }
    });
  });

  // Excluir a conta inteira (para quem tem ou não cadastro)
  $('.container', el).insertAdjacentHTML('beforeend', html`<section class="card block" style="border-color:#efc3be" aria-labelledby="h-del">
      <h2 id="h-del">${icon('trash-2', { size: 22 })} Excluir minha conta</h2>
      <p class="muted" style="margin:0 0 12px">Apaga <b>tudo</b>: seu e-mail, senha, cadastro, foto e fotos de trabalhos. Não dá para desfazer.</p>
      <button class="btn btn-danger-outline" type="button" data-delete-account>Excluir minha conta e todos os meus dados</button></section>`.s);
  $('[data-delete-account]', el).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const ok = await confirmDialog({
      title: 'Excluir minha conta?',
      message: 'Seu e-mail, seu cadastro e todas as fotos serão apagados para sempre. Esta ação não pode ser desfeita.',
      confirmText: 'Sim, excluir tudo', danger: true,
    });
    if (!ok) return;
    await withBusy(btn, async () => {
      try {
        await api.deleteAccount(worker);
        toast('Conta excluída. Seus dados foram apagados.', 'success');
        ctx.navigate('/', { replace: true });
      } catch (er) { toast(friendlyError(er), 'error'); }
    });
  });
  $('[data-logout]', el).addEventListener('click', async () => {
    await api.signOut();
    toast('Você saiu da conta.', 'info');
    ctx.navigate('/', { replace: true });
  });
}
