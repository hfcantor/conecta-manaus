// Pesquisa de profissionais (sem login). Filtros: texto, categoria, profissão, comunidade, serviço.
import { html, icon, mount, $, skeletonCards, emptyState, errorState } from '../ui.js';
import * as api from '../api.js';
import { workerCard, bairroOptions } from '../components.js';
import { COMMUNITIES, parseSearchQuery, extractCommunity, friendlyError } from '../utils.js';

const PAGE = 12;

export async function searchView({ el, ctx, query, isCurrent }) {
  const f = {
    q: (query.get('q') ?? '').slice(0, 80),
    cat: query.get('cat') ?? '',
    prof: query.get('prof') ?? '',
    com: query.get('com') ?? '',
    serv: (query.get('serv') ?? '').slice(0, 40),
  };
  if (!COMMUNITIES.includes(f.com)) f.com = '';
  // Sem comunidade na URL, usa a escolhida na página inicial
  if (!query.has('com') && ctx.state.community) f.com = ctx.state.community;

  mount(el, html`<div class="container route-enter">
    <div class="page-head"><h1>Buscar profissionais</h1>
      <p class="muted">Digite o que você precisa, por exemplo: <i>“preciso de um pedreiro”</i>.</p></div>
    <form class="card filters" data-form novalidate>
      <div class="searchbar" role="search">
        ${icon('search', { size: 24 })}
        <label class="sr-only" for="s-q">Qual serviço você está procurando?</label>
        <input id="s-q" name="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Qual serviço você está procurando?" maxlength="80">
        <button class="btn btn-primary" type="submit" aria-label="Buscar">${icon('search', { size: 22, cls: 'only-narrow' })}<span class="btn-label">Buscar</span></button>
      </div>
      <div class="filters-grid">
        <label class="field" style="margin:0"><span class="label">Categoria</span>
          <select class="input" name="cat" data-f-cat><option value="">Todas as categorias</option></select></label>
        <label class="field" style="margin:0"><span class="label">Profissão</span>
          <select class="input" name="prof" data-f-prof><option value="">Todas as profissões</option></select></label>
        <label class="field" style="margin:0"><span class="label">Bairro</span>
          <select class="input" name="com"><option value="">Toda Manaus</option>
            ${bairroOptions()}</select></label>
        <label class="field" style="margin:0"><span class="label">Serviço oferecido</span>
          <input class="input" name="serv" maxlength="40" placeholder="Ex.: reboco, corte social" autocomplete="off"></label>
      </div>
    </form>
    <div data-info class="results-info"></div>
    <div data-results aria-live="polite">${skeletonCards(4)}</div>
    <div class="center" style="margin-top:18px" data-more-wrap hidden><button class="btn btn-outline" type="button" data-more>Mostrar mais profissionais</button></div>
  </div>`);

  const form = $('[data-form]', el);
  form.q.value = f.q; form.com.value = f.com; form.serv.value = f.serv;

  let catalog = [];
  try { catalog = await api.getCatalog(); } catch { /* filtros funcionam sem catálogo */ }
  if (!isCurrent()) return;
  const catSel = form.cat, profSel = form.prof;
  catSel.insertAdjacentHTML('beforeend', catalog.map((c) => `<option value="${c.slug}">${c.name.replace(/</g, '&lt;')}</option>`).join(''));
  const fillProf = () => {
    const list = (f.cat ? catalog.filter((c) => c.slug === f.cat) : catalog).flatMap((c) => c.professions.filter((p) => p.active));
    profSel.innerHTML = '<option value="">Todas as profissões</option>' + list.map((p) => `<option>${p.name.replace(/</g, '&lt;')}</option>`).join('');
    if (f.prof && !list.some((p) => p.name === f.prof)) {
      // profissão vinda da URL que não está no catálogo (ou de outra categoria)
      profSel.insertAdjacentHTML('beforeend', `<option>${f.prof.replace(/</g, '&lt;')}</option>`);
    }
    profSel.value = f.prof;
  };
  catSel.value = f.cat; fillProf();

  const writeUrl = () => {
    const p = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v) p.set(k, v); });
    // Guarda também "com" vazio para não reaplicar a comunidade da home
    if (!f.com) p.set('com', '');
    ctx.navigate('/buscar' + (p.toString() ? '?' + p.toString() : ''), { replace: true, silent: true });
  };

  let offset = 0, loading = false, runId = 0;
  const resultsBox = $('[data-results]', el), moreWrap = $('[data-more-wrap]', el), infoBox = $('[data-info]', el);

  const effective = () => {
    // "barbeiro no Centro" -> comunidade vira filtro
    const { community, rest } = extractCommunity(f.q);
    return { com: f.com || community || '', terms: parseSearchQuery(rest) };
  };

  const infoHtml = () => {
    const { com, terms } = effective();
    const chips = [];
    if (terms.length) chips.push(['q', `“${terms.join(' ')}”`]);
    if (f.cat) chips.push(['cat', catalog.find((c) => c.slug === f.cat)?.name ?? f.cat]);
    if (f.prof) chips.push(['prof', f.prof]);
    if (com) chips.push(['com', com]);
    if (f.serv) chips.push(['serv', `Serviço: ${f.serv}`]);
    return html`<div class="active-filters">${chips.map(([k, label]) => html`<button type="button" class="chip-x" data-clear="${k}" aria-label="Remover filtro ${label}">${label} ${icon('x', { size: 16 })}</button>`)}</div>
      ${chips.length ? html`<button type="button" class="btn btn-ghost btn-sm" data-clear-all>Limpar tudo</button>` : ''}`;
  };

  async function run(reset = true) {
    if (loading && !reset) return;
    const id = ++runId;
    loading = true;
    if (reset) { offset = 0; mount(resultsBox, skeletonCards(4)); moreWrap.hidden = true; }
    mount(infoBox, infoHtml());
    const { com, terms } = effective();
    try {
      const rows = await api.searchWorkers({
        terms, category: f.cat, community: com, profession: f.prof, service: f.serv, limit: PAGE + 1, offset,
      });
      if (!isCurrent() || id !== runId) return;
      const more = rows.length > PAGE;
      const page = rows.slice(0, PAGE);
      if (reset && (f.q || f.cat || f.prof || f.serv)) api.trackEvent('search', { community: com || null, term: f.q || f.prof || f.cat || f.serv });
      if (reset && !page.length) {
        mount(resultsBox, emptyState({
          iconName: 'search', title: 'Nenhum profissional encontrado',
          text: 'Tente outra palavra (ex.: “pedreiro”, “motorista”), escolha “Todas as comunidades” ou limpe os filtros.',
          action: html`<div class="row" style="justify-content:center"><button class="btn btn-outline" type="button" data-clear-all>Limpar filtros</button>
            <a class="btn btn-primary" href="#/cadastrar">Sou profissional, quero me cadastrar</a></div>`,
        }));
      } else if (reset) {
        mount(resultsBox, html`<div class="grid-cards" data-grid>${page.map(workerCard)}</div>`);
      } else {
        $('[data-grid]', resultsBox).insertAdjacentHTML('beforeend', page.map((w, i) => workerCard(w, i).s).join(''));
      }
      offset += page.length;
      moreWrap.hidden = !more;
    } catch (err) {
      if (!isCurrent() || id !== runId) return;
      mount(resultsBox, errorState(friendlyError(err)));
      $('[data-retry]', resultsBox)?.addEventListener('click', () => run(true));
    } finally { if (id === runId) loading = false; }
  }

  const clear = (k) => {
    if (k === 'q') form.q.value = f.q = '';
    if (k === 'cat') { form.cat.value = f.cat = ''; f.prof = ''; fillProf(); }
    if (k === 'prof') { f.prof = ''; profSel.value = ''; }
    if (k === 'com') { form.com.value = f.com = ''; if (extractCommunity(f.q).community) form.q.value = f.q = extractCommunity(f.q).rest; }
    if (k === 'serv') form.serv.value = f.serv = '';
    writeUrl(); run();
  };
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-clear]');
    if (c) { clear(c.dataset.clear); return; }
    if (e.target.closest('[data-clear-all]')) {
      ['q', 'cat', 'prof', 'com', 'serv'].forEach((k) => { f[k] = ''; });
      form.reset(); form.q.value = ''; catSel.value = ''; fillProf(); writeUrl(); run();
    }
  });
  $('[data-more]', el).addEventListener('click', () => run(false));

  form.addEventListener('submit', (e) => { e.preventDefault(); f.q = form.q.value.trim(); f.serv = form.serv.value.trim(); writeUrl(); run(); });
  catSel.addEventListener('change', () => { f.cat = catSel.value; f.prof = ''; fillProf(); writeUrl(); run(); });
  profSel.addEventListener('change', () => { f.prof = profSel.value; writeUrl(); run(); });
  form.com.addEventListener('change', () => { f.com = form.com.value; writeUrl(); run(); });
  let t;
  form.serv.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.serv = form.serv.value.trim(); writeUrl(); run(); }, 450); });

  run();
}
