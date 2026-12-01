// Página inicial
import { isAndroidApp } from '../platform.js';
import { html, raw, icon, mount, $, skeletonCards, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { workerCard, bairroOptions } from '../components.js';
import { postCard, bindPosts } from '../social.js';
import { statusBar } from '../status.js';
import { weekCard } from '../achievements.js';
import { pollCard, bindPolls } from '../polls.js';
import { openLightbox } from './profile.js';
import { COMMUNITIES, friendlyError } from '../utils.js';

const LANDSCAPE = `<svg class="hero-land" viewBox="0 0 1200 70" preserveAspectRatio="none" aria-hidden="true">
  <path d="M0 70 V40 C 150 22, 300 52, 450 38 S 750 20, 900 36 S 1100 48, 1200 30 V70Z" fill="#d4892a" opacity=".35"/>
  <path d="M0 70 V50 C 180 36, 330 62, 520 48 S 820 34, 1000 50 S 1140 56, 1200 46 V70Z" fill="#11100c" opacity=".35"/>
  <path d="M0 70 V60 C 200 52, 380 66, 600 58 S 1000 52, 1200 60 V70Z" fill="#f3f8f7"/></svg>`;

export function searchHref({ q, cat, com, prof } = {}) {
  const p = new URLSearchParams();
  if (q) p.set('q', q);
  if (cat) p.set('cat', cat);
  if (prof) p.set('prof', prof);
  if (com) p.set('com', com);
  const s = p.toString();
  return '#/buscar' + (s ? '?' + s : '');
}

function categoryGroups(catalog, com, ctx) {
  return html`${catalog.map((c, i) => html`
    <section class="cat-group cat-${i % 5}" aria-labelledby="cg-${c.slug}">
      <h3 class="cat-group-title" id="cg-${c.slug}"><span class="tile">${icon(c.icon, { size: 20 })}</span>${c.name}
        <a href="${searchHref({ cat: c.slug, com })}">Ver todos ${icon('chevron-right', { size: 16 })}</a></h3>
      <div class="prof-grid">
        ${c.professions.filter((p) => p.active).map((p) => html`
          <a class="prof-tile" href="${searchHref({ cat: c.slug, prof: p.name, com })}"><span class="ico">${icon(p.icon, { size: 22 })}</span>${p.name}</a>`)}
        <a class="prof-tile" href="${searchHref({ cat: c.slug, com })}"><span class="ico">${icon('layers', { size: 22 })}</span>Outros de ${c.name}</a>
      </div>
    </section>`)}`;
}

export async function homeView({ el, ctx, isCurrent }) {
  const { state } = ctx;
  const shell = () => html`
    <section class="hero">
      <div class="container hero-content">
        <h1>Encontre profissionais perto de você!</h1>
        <p class="slogan">Quem precisa encontra. Quem trabalha aparece.</p>
        <form class="searchbar" role="search" data-search>
          ${icon('search', { size: 24 })}
          <label class="sr-only" for="home-q">Qual serviço você está procurando?</label>
          <input id="home-q" name="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Qual serviço você está procurando?" maxlength="80">
          <button class="btn btn-primary" type="submit" aria-label="Buscar">${icon('search', { size: 22, cls: 'only-narrow' })}<span class="btn-label">Buscar</span></button>
        </form>
        <div class="community-pick">
          <label class="label" for="home-com">${icon('map-pin', { size: 16 })} Em qual bairro?</label>
          <select class="input com-select" id="home-com" data-seg>
            <option value="">Toda Manaus</option>
            ${bairroOptions(state.community ?? '')}
          </select>
        </div>
      </div>
      ${raw(LANDSCAPE)}
    </section>
    <div class="container hero-cta">
      <div class="cta-card">
        <div class="cta-text"><h2>Você trabalha em Manaus?</h2><p>Cadastre seu serviço de graça e seja encontrado por quem precisa.</p></div>
        <a class="btn btn-primary btn-xl" href="#/cadastrar" data-cta-register>${icon('user-round-plus', { size: 24 })} CADASTRAR MEU SERVIÇO</a>
      </div>
      ${isAndroidApp ? '' : html`<a class="vip-strip" href="#/vip">${icon('crown', { size: 20 })} <span><b>Área VIP:</b> apareça primeiro nas buscas. O cadastro continua grátis.</span> ${icon('chevron-right', { size: 18 })}</a>`}
    </div>
    <div class="container">
      <div data-status></div>
      <div data-news></div>
      <div data-polls></div>
      <a class="suggest-strip" href="#/sugestoes" style="margin-bottom:16px">${icon('message-square', { size: 20 })} <span><b>Tem uma ideia?</b> Mande sua sugestão para o administrador.</span> ${icon('chevron-right', { size: 18 })}</a>
      <section class="section" aria-labelledby="h-join">
        <h2 class="sr-only" id="h-join">Participe</h2>
        <div class="join-tiles">
          <a class="join-tile t1" href="#/pedidos"><span class="jt-ico">${icon('hand-helping', { size: 26 })}</span><b>Pedir um profissional</b><span>Conte o que precisa e receba respostas</span></a>
          <a class="join-tile t2" href="#/mural"><span class="jt-ico">${icon('megaphone', { size: 26 })}</span><b>Mural dos bairros</b><span>Avisos, vagas, vendas e doações</span></a>
          <a class="join-tile t3" href="#/feed"><span class="jt-ico">${icon('newspaper', { size: 26 })}</span><b>Feed de trabalhos</b><span>Veja o que os profissionais fazem</span></a>
        </div>
      </section>
      <div data-week></div>
      <section class="section" aria-labelledby="h-cats">
        <div class="section-head"><h2 id="h-cats">O que você precisa?</h2></div>
        <div data-cats>${skeletonCards(2)}</div>
      </section>
      <div data-featured></div>
      <div data-feed-teaser></div>
      <section class="section" aria-labelledby="h-recent">
        <div class="section-head"><h2 id="h-recent">Cadastrados recentemente</h2><a class="link-more" data-more href="#/buscar">Ver todos ${icon('chevron-right', { size: 16 })}</a></div>
        <div data-recent>${skeletonCards(3)}</div>
      </section>
    </div>`;
  mount(el, shell());

  // Busca
  $('[data-search]', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    ctx.navigate(searchHref({ q, com: state.community }).slice(1));
  });

  // Comunidade
  const loadLists = async () => {
    const com = state.community || null;
    const moreLink = $('[data-more]', el);
    if (moreLink) moreLink.setAttribute('href', searchHref({ com }));
    const featBox = $('[data-featured]', el), recentBox = $('[data-recent]', el);
    mount(recentBox, skeletonCards(3));
    try {
      const [featured, recent] = await Promise.all([
        api.searchWorkers({ community: com, featured: true, limit: 6 }),
        api.searchWorkers({ community: com, sort: 'recent', limit: 6 }),
      ]);
      if (!isCurrent()) return;
      mount(featBox, featured.length ? html`<section class="section" aria-labelledby="h-feat">
        <div class="section-head"><h2 id="h-feat">Profissionais em destaque</h2></div>
        <div class="grid-cards">${featured.map(workerCard)}</div></section>` : '');
      if (recent.length) mount(recentBox, html`<div class="grid-cards">${recent.map(workerCard)}</div>`);
      else {
        mount(recentBox, emptyState({
          iconName: 'users-round',
          title: com ? `Ainda não há profissionais em ${com}` : 'Ainda não há profissionais cadastrados',
          text: 'Seja o primeiro a aparecer! O cadastro é grátis e leva poucos minutos.',
          action: html`<a class="btn btn-primary" href="#/cadastrar">Cadastrar meu serviço</a>`,
        }));
      }
    } catch (err) {
      if (!isCurrent()) return;
      mount(recentBox, errorState(friendlyError(err)));
      $('[data-retry]', recentBox)?.addEventListener('click', loadLists);
    }
  };

  const seg = $('[data-seg]', el);
  seg.addEventListener('change', async () => {
    ctx.setCommunity(seg.value || null);
    renderCats();
    loadLists();
  });

  let catalog = [];
  const renderCats = () => {
    mount($('[data-cats]', el), categoryGroups(catalog, state.community, ctx));
  };
  try {
    catalog = await api.getCatalog();
    if (!isCurrent()) return;
    renderCats();
  } catch (err) {
    if (!isCurrent()) return;
    mount($('[data-cats]', el), errorState(friendlyError(err)));
    $('[data-retry]', el)?.addEventListener('click', () => homeView({ el, ctx, isCurrent }));
  }
  loadLists();
  loadTeaser();
  loadExtras();
  loadPolls();
  loadNews();

  async function loadExtras() {
    let worker = null;
    if (state.user) { try { worker = await api.getMyWorker(state.user.id); } catch { /* segue */ } }
    statusBar($('[data-status]', el), ctx, { worker, isCurrent });
    const w = await api.workerOfWeek();
    if (isCurrent() && w) mount($('[data-week]', el), html`<div class="section">${weekCard(w)}</div>`);
  }

  async function loadNews() {
    try {
      const [n] = await api.listNews(1);
      if (!isCurrent() || !n || Date.now() - new Date(n.created_at) > 14 * 864e5) return;
      mount($('[data-news]', el), html`<section class="section"><a class="card block news-item" href="#/novidades" style="margin:0;text-decoration:none;color:inherit">
        <span class="pill">${icon('megaphone', { size: 14 })} Novidade do administrador</span><h3>${n.title}</h3>${n.body ? html`<p>${n.body.length > 160 ? n.body.slice(0, 160) + '…' : n.body}</p>` : ''}</a></section>`);
    } catch { /* a página funciona sem as novidades */ }
  }

  async function loadPolls() {
    const box = $('[data-polls]', el);
    try {
      let polls = (await api.listPolls({ community: state.community || null, onlyOpen: true, limit: 2 }));
      if (!isCurrent() || !polls.length) return;
      const draw = () => {
        mount(box, html`<section class="section" aria-labelledby="h-polls">
          <div class="section-head"><h2 id="h-polls">${icon('chart-column', { size: 22 })} Dê sua opinião</h2><a class="link-more" href="#/enquetes">Ver enquetes ${icon('chevron-right', { size: 16 })}</a></div>
          <div class="stack">${polls.map((p) => pollCard(p))}</div></section>`);
        bindPolls(box, ctx, polls, (fresh) => { polls = polls.map((x) => (x.id === fresh.id ? fresh : x)); draw(); });
      };
      draw();
    } catch { /* a página funciona sem as enquetes */ }
  }

  async function loadTeaser() {
    const box = $('[data-feed-teaser]', el);
    try {
      const posts = await api.listPosts({ limit: 3, vipFirst: true });
      if (!isCurrent() || !posts.length) return;
      mount(box, html`<section class="section" aria-labelledby="h-feed">
        <div class="section-head"><h2 id="h-feed">Novidades no feed</h2><a class="link-more" href="#/feed">Ver o feed ${icon('chevron-right', { size: 16 })}</a></div>
        <div class="feed-teaser" data-posts>${posts.map((p) => postCard(p))}</div></section>`);
      bindPosts($('[data-posts]', box), ctx, posts, { openLightbox });
      api.viewPosts(posts.map((p) => p.id));
    } catch { /* o resto da página funciona sem o feed */ }
  }
}
