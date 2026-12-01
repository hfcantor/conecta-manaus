// Área VIP (#/vip): planos, pagamento pelo Mercado Pago e status
import { html, icon, mount, $, $$, toast, withBusy, errorState } from '../ui.js';
import * as api from '../api.js';
import { friendlyError } from '../utils.js';
import { vipBadge } from '../social.js';
import { isAndroidApp } from '../platform.js';

const money = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (d) => new Date(d).toLocaleDateString('pt-BR');

const PERKS = [
  ['trending-up', 'Aparece primeiro', 'Seu perfil fica no topo das buscas da sua profissão e comunidade.'],
  ['crown', 'Selo VIP', 'Um selo dourado no seu perfil, nas buscas e nas suas publicações.'],
  ['star', 'Vitrine na página inicial', 'Entra na seção "Profissionais em destaque" da página inicial.'],
  ['heart', 'Mais clientes', 'Mais pessoas veem seu trabalho e chamam no WhatsApp.'],
];

export async function vipView({ el, ctx, query, isCurrent }) {
  const { state } = ctx;
  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  let plans = [], worker = null, payments = [];
  try {
    [plans, worker] = await Promise.all([api.vipPlans(), state.user ? api.getMyWorker(state.user.id) : null]);
    if (worker) payments = await api.myVipPayments().catch(() => []);
  } catch (er) {
    if (!isCurrent()) return;
    mount(el, html`<div class="container">${errorState(friendlyError(er))}</div>`);
    $('[data-retry]', el)?.addEventListener('click', () => ctx.rerender());
    return;
  }
  if (!isCurrent()) return;

  const vipUntil = worker?.vip_until && new Date(worker.vip_until) > new Date() ? worker.vip_until : null;
  const back = query.get('pagamento');
  const monthly = plans.find((p) => p.code === 'mensal');

  mount(el, html`<div class="container route-enter vip-page">
    <section class="vip-hero">
      <span class="vip-crown">${icon('crown', { size: 38 })}</span>
      <h1>Área VIP</h1>
      <p>O Conecta Manaus é e sempre será <b>grátis</b>. O VIP é para quem quer <b>mais destaque</b>.</p>
      ${vipUntil ? html`<div class="vip-active">${vipBadge()} Seu VIP está ativo até <b>${date(vipUntil)}</b></div>` : ''}
    </section>

    ${back === 'ok' ? html`<div class="alert ok">${icon('circle-check')}<div><strong>Pagamento recebido!</strong><p>Assim que o Mercado Pago confirmar, seu VIP é ativado e você recebe um aviso. No Pix isso leva poucos segundos.</p></div></div>` : ''}
    ${back === 'pendente' ? html`<div class="alert warn">${icon('clock')}<div><strong>Pagamento em análise</strong><p>Quando o Mercado Pago aprovar, seu VIP é ativado automaticamente e você recebe um aviso.</p></div></div>` : ''}
    ${back === 'erro' ? html`<div class="alert danger">${icon('circle-x')}<div><strong>O pagamento não foi concluído</strong><p>Nada foi cobrado. Você pode tentar de novo.</p></div></div>` : ''}

    <section class="perks">${PERKS.map(([ic, t, d]) => html`<div class="card perk"><span class="perk-ico">${icon(ic, { size: 22 })}</span><div><b>${t}</b><p class="muted small">${d}</p></div></div>`)}</section>

    ${isAndroidApp ? html`<div class="alert info">${icon('info')}<div><strong>A contratação do VIP não está disponível neste aplicativo.</strong>
      <p>Aqui você acompanha os benefícios e a validade do seu VIP.</p></div></div>` : html`<section class="plans">${plans.map((p) => {
      const perMonth = p.days >= 300 ? Number(p.price) / 12 : null;
      const save = perMonth && monthly ? Math.round((1 - Number(p.price) / (Number(monthly.price) * 12)) * 100) : 0;
      return html`<article class="card plan ${p.code === 'anual' ? 'best' : ''}">
        ${p.code === 'anual' && save > 0 ? html`<span class="plan-tag">Economize ${save}%</span>` : ''}
        <h2>${p.name}</h2>
        <div class="price">${money(p.price)}<span>/${p.code === 'anual' ? 'ano' : 'mês'}</span></div>
        ${perMonth ? html`<p class="muted small">Sai por ${money(perMonth)} por mês</p>` : html`<p class="muted small">${p.days} dias de destaque</p>`}
        <button class="btn ${p.code === 'anual' ? 'btn-primary' : 'btn-outline'} btn-block" type="button" data-plan="${p.code}">
          ${vipUntil ? 'Renovar' : 'Quero ser VIP'}</button>
      </article>`;
    })}</section>
    <p class="center muted small">${icon('shield-check', { size: 14 })} Pagamento seguro pelo Mercado Pago: Pix, cartão ou boleto. Não é assinatura automática: você renova quando quiser.${vipUntil ? ' Renovando antes de vencer, os dias são somados.' : ''}</p>`}

    <a class="card block ref-banner" href="#/indicar"><span class="ref-banner-ico">${icon('gift', { size: 24 })}</span>
      <span><b>Ganhe VIP grátis indicando</b><span class="muted small">A cada 5 profissionais que você trouxer e forem aprovados, você ganha 1 semana de VIP.</span></span></a>

    ${payments.length ? html`<section class="card block"><h2>${icon('clipboard-list', { size: 22 })} Meus pagamentos</h2>
      <ul class="pay-list">${payments.map((p) => html`<li><span>${p.plan === 'anual' ? 'VIP Anual' : 'VIP Mensal'} • ${money(p.amount)}</span>
        <span class="muted small">${date(p.created_at)}</span>
        <span class="pill ${p.status === 'paid' ? '' : p.status === 'failed' ? 'danger' : 'warn'}">${p.status === 'paid' ? 'Pago' : p.status === 'failed' ? 'Não concluído' : 'Aguardando'}</span></li>`)}</ul></section>` : ''}
  </div>`);

  $$('[data-plan]', el).forEach((b) => b.addEventListener('click', async () => {
    if (!state.user) { toast('Entre na sua conta de profissional para assinar.', 'info'); ctx.navigate('/entrar?next=%2Fvip'); return; }
    if (!worker) { toast('Primeiro cadastre seu serviço (é grátis).', 'info'); ctx.navigate('/cadastrar'); return; }
    if (worker.status !== 'approved') { toast('Seu cadastro precisa estar aprovado para virar VIP.', 'info'); return; }
    await withBusy(b, async () => {
      try {
        const { url } = await api.vipCheckout(b.dataset.plan);
        location.href = url;
      } catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Abrindo pagamento…');
  }));

  // voltou do Mercado Pago: confere o status algumas vezes
  if (back === 'ok' && worker && !vipUntil) {
    let tries = 0;
    const t = setInterval(async () => {
      if (!isCurrent() || ++tries > 10) { clearInterval(t); return; }
      try {
        const w = await api.getMyWorker(state.user.id);
        if (w?.vip_until && new Date(w.vip_until) > new Date()) { clearInterval(t); toast('Seu VIP está ativo!', 'success'); ctx.navigate('/vip', { replace: true }); }
      } catch { /* tenta de novo */ }
    }, 4000);
  }
}
