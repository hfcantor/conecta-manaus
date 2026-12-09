// Perfil público do trabalhador
import { canShare, share, publicBase } from '../native.js';
import { html, icon, avatar, mount, $, openModal, toast, withBusy, errorState, emptyState } from '../ui.js';
import * as api from '../api.js';
import { badgeChips } from '../achievements.js';
import { waButton, waHref, communityBadges, statusPill } from '../components.js';
import { formatWhatsapp, friendlyError, timeAgo, firstName } from '../utils.js';
import { stars, vipBadge, postCard, bindPosts, requireLogin, ensureName, ensureTerms, openChatWith, openSafetyMenu } from '../social.js';

const REASONS = [
  ['golpe', 'Tentou me enganar / golpe'],
  ['perfil_falso', 'Perfil falso'],
  ['numero_errado', 'WhatsApp errado ou de outra pessoa'],
  ['conteudo_improprio', 'Foto ou texto impróprio'],
  ['outro', 'Outro motivo'],
];

export async function profileView({ el, ctx, params, query, isCurrent }) {
  const id = params[0];
  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  let w, preview = false, photos = [];
  try {
    w = await api.getPublicWorker(id);
    if (!w && ctx.state.user) {
      // dono ou administrador podem ver o perfil antes da aprovação
      const full = await api.getWorkerFull(id);
      if (full) { w = { ...full, gallery: full.photos.map((p) => p.path), category_name: null }; preview = true; }
    }
  } catch (err) {
    if (!isCurrent()) return;
    mount(el, html`<div class="container">${errorState(friendlyError(err))}</div>`);
    $('[data-retry]', el)?.addEventListener('click', () => profileView({ el, ctx, params, isCurrent }));
    return;
  }
  if (!isCurrent()) return;
  if (!w) {
    mount(el, html`<div class="container" style="padding-top:24px">${emptyState({
      iconName: 'user-round', title: 'Perfil não encontrado',
      text: 'Este profissional não está mais disponível ou o endereço está errado.',
      action: html`<a class="btn btn-primary" href="#/buscar">Buscar outros profissionais</a>`,
    })}</div>`);
    return;
  }
  photos = (w.gallery ?? []).map((p) => api.photoUrl(p));
  document.title = `${w.full_name} — ${w.profession} | Conecta Manaus`;

  if (!preview) api.trackEvent('profile_view', { worker: w.id });

  // é o próprio dono olhando?
  let mine = preview;
  if (!mine && ctx.state.user) { try { mine = (await api.getMyWorker(ctx.state.user.id))?.id === w.id; } catch { /* ok */ } }
  if (!isCurrent()) return;
  const ach = preview ? null : await api.workerAchievements(w.id);
  if (!isCurrent()) return;

  const services = w.services ?? [];
  mount(el, html`<div class="container route-enter">
    <a class="back-link" href="#/buscar" data-back>${icon('arrow-left', { size: 20 })} Voltar</a>
    ${preview ? html`<div class="alert warn" style="margin-top:12px">${icon('info')}<div><strong>Só você está vendo este perfil</strong>
      <p>${w.status === 'pending' ? 'Ele aparecerá para todos quando for aprovado.' : 'Este cadastro não está visível ao público.'}</p></div></div>` : ''}
    <article class="profile-hero">
      <div class="profile-cover"></div>
      <div class="profile-body">
        ${avatar(w.full_name, api.photoUrl(w.photo_path), 108)}
        <h1>${w.full_name}</h1>
        <div class="profile-prof">${icon('briefcase', { size: 20 })} ${w.profession}
          ${w.vip ? vipBadge() : w.featured ? html`<span class="pill">${icon('star', { size: 14 })} Destaque</span>` : ''}
          ${preview ? statusPill(w.status) : ''}</div>
        <div class="profile-meta">${communityBadges(w)}</div>
        ${badgeChips(ach)}
        <div class="profile-stats">
          <a href="#avaliacoes" data-goto-reviews>${w.rating_count ? html`${stars(w.rating_avg, { size: 18 })} <b>${Number(w.rating_avg).toFixed(1).replace('.', ',')}</b> <span class="muted">(${w.rating_count} ${w.rating_count === 1 ? 'avaliação' : 'avaliações'})</span>` : html`<span class="muted">${icon('star', { size: 16 })} Sem avaliações ainda</span>`}</a>
          <span><b data-fcount>${w.followers_count ?? 0}</b> <span class="muted" data-flabel>${(w.followers_count ?? 0) === 1 ? 'seguidor' : 'seguidores'}</span></span>
        </div>
        ${mine || preview ? '' : html`<div class="profile-social">
          <button class="btn btn-outline" type="button" data-follow aria-pressed="false">${icon('user-plus', { size: 20 })} Seguir</button>
          <button class="btn btn-outline" type="button" data-fav aria-pressed="false" aria-label="Salvar nos favoritos">${icon('heart', { size: 20 })} Salvar</button>
          <button class="btn btn-navy" type="button" data-chat>${icon('message-square', { size: 20 })} Mensagem</button>
        </div>`}
        <div class="wa-inline" style="margin-top:6px">${waButton(w, { big: true })}</div>
        <p class="tip">${icon('shield-check', { size: 18 })} <span>Número do WhatsApp: <b>${formatWhatsapp(w.whatsapp)}</b>. Combine o valor antes de começar e não pague adiantado a quem você não conhece.</span></p>
      </div>
    </article>

    <section class="card block" aria-labelledby="h-sobre">
      <h2 id="h-sobre">${icon('clipboard-list', { size: 22 })} Sobre o serviço</h2>
      <p style="white-space:pre-line;margin:0">${w.description}</p>
    </section>

    ${services.length ? html`<section class="card block" aria-labelledby="h-serv">
      <h2 id="h-serv">${icon('hammer', { size: 22 })} Serviços oferecidos</h2>
      <ul class="service-list">${services.map((s) => html`<li>${icon('check', { size: 16 })} ${s}</li>`)}</ul></section>` : ''}

    <section class="card block" aria-labelledby="h-gal">
      <h2 id="h-gal">${icon('image', { size: 22 })} Trabalhos realizados</h2>
      ${photos.length
        ? html`<div class="gallery">${photos.map((u, i) => html`<button type="button" data-photo="${i}" aria-label="Ampliar foto ${i + 1} de ${photos.length}"><img src="${u}" alt="Trabalho realizado por ${w.full_name} — foto ${i + 1}" loading="lazy" decoding="async"></button>`)}</div>`
        : html`<p class="muted" style="margin:0">Este profissional ainda não enviou fotos de trabalhos.</p>`}
    </section>

    ${preview ? '' : html`<section class="card block" aria-labelledby="h-posts">
      <h2 id="h-posts">${icon('newspaper', { size: 22 })} Publicações</h2><div data-posts><span class="spinner" role="status" aria-label="Carregando"></span></div></section>
    <section class="card block" id="avaliacoes" aria-labelledby="h-rev">
      <h2 id="h-rev">${icon('star', { size: 22 })} Avaliações</h2><div data-reviews><span class="spinner" role="status" aria-label="Carregando"></span></div></section>`}

    <div class="row" style="margin-top:14px">
      <button class="btn btn-outline btn-sm" type="button" data-share>${icon('share-2', { size: 18 })} Compartilhar perfil</button>
      ${preview ? '' : html`<button class="btn btn-danger-outline btn-sm" type="button" data-report>${icon('flag', { size: 18 })} Denunciar este perfil</button>`}
      ${preview || mine ? '' : html`<button class="btn btn-ghost btn-sm" type="button" data-block-worker>${icon('ban', { size: 18 })} Bloquear</button>`}
    </div>
    <div class="profile-pad"></div>
  </div>
  ${preview ? '' : html`<div class="wa-sticky">${waButton(w, { big: true })}</div>`}`);

  // voltar: se veio de dentro do app volta no histórico, senão vai para a busca
  $('[data-back]', el).addEventListener('click', (e) => {
    if (ctx.hasHistory()) { e.preventDefault(); history.back(); }
  });

  // galeria ampliada
  el.querySelectorAll('[data-photo]').forEach((b) => b.addEventListener('click', () => openLightbox(photos, Number(b.dataset.photo))));

  // compartilhar
  $('[data-share]', el).addEventListener('click', async () => {
    const base = publicBase();
    const url = preview ? location.href : `${base}/p/${w.id}`;   // /p/<id> mostra foto e nome na prévia do WhatsApp
    const data = { title: `${w.full_name} — ${w.profession}`, text: `${w.full_name}, ${w.profession} no Conecta Manaus`, url };
    try {
      if (canShare()) await share(data);
      else { await navigator.clipboard.writeText(url); toast('Link copiado!', 'success'); }
    } catch (e) { if (e?.name !== 'AbortError') { toast('Copie o endereço da página para compartilhar.', 'info'); } }
  });

  // denúncia
  $('[data-report]', el)?.addEventListener('click', () => openReport(w));
  $('[data-block-worker]', el)?.addEventListener('click', () => openSafetyMenu(ctx, 'worker', w.id, { canReport: false, onBlocked: () => ctx.navigate('/buscar') }));

  if (preview) return;

  // ----- seguir -----
  const fBtn = $('[data-follow]', el);
  const paintFollow = (on) => {
    if (!fBtn) return;
    fBtn.setAttribute('aria-pressed', String(on));
    fBtn.classList.toggle('btn-primary', on); fBtn.classList.toggle('btn-outline', !on);
    mount(fBtn, html`${icon(on ? 'user-check' : 'user-plus', { size: 20 })} ${on ? 'Seguindo' : 'Seguir'}`);
  };
  if (fBtn && ctx.state.user) api.isFollowing(w.id).then(paintFollow).catch(() => {});
  fBtn?.addEventListener('click', async () => {
    if (!requireLogin(ctx, `Entre para seguir ${firstName(w.full_name)}.`)) return;
    const on = fBtn.getAttribute('aria-pressed') !== 'true';
    await withBusy(fBtn, async () => {
      try {
        await api.setFollow(w.id, on);
        const c = $('[data-fcount]', el); const n = Math.max(0, Number(c.textContent) + (on ? 1 : -1));
        c.textContent = n; $('[data-flabel]', el).textContent = n === 1 ? 'seguidor' : 'seguidores';
        if (on) toast(`Você vai ver as publicações de ${firstName(w.full_name)} no seu feed.`, 'success');
      } catch (er) { toast(friendlyError(er), 'error'); }
    });
    paintFollow(on);
  });
  // ----- favoritos -----
  const favBtn = $('[data-fav]', el);
  const paintFav = (on) => {
    if (!favBtn) return;
    favBtn.setAttribute('aria-pressed', String(on));
    favBtn.classList.toggle('btn-primary', on); favBtn.classList.toggle('btn-outline', !on);
    mount(favBtn, html`${icon('heart', { size: 20 })} ${on ? 'Salvo' : 'Salvar'}`);
  };
  if (favBtn && ctx.state.user) api.isFavorite(w.id).then(paintFav).catch(() => {});
  favBtn?.addEventListener('click', async () => {
    if (!requireLogin(ctx, `Entre para salvar ${firstName(w.full_name)} nos favoritos.`)) return;
    const on = favBtn.getAttribute('aria-pressed') !== 'true';
    await withBusy(favBtn, async () => {
      try { await api.setFavorite(w.id, on); toast(on ? 'Salvo nos seus favoritos.' : 'Removido dos favoritos.', 'success'); }
      catch (er) { toast(friendlyError(er), 'error'); return; }
    });
    paintFav(on);
  });
  $('[data-chat]', el)?.addEventListener('click', () => openChatWith(ctx, w));
  $('[data-goto-reviews]', el).addEventListener('click', (e) => { e.preventDefault(); $('#avaliacoes', el)?.scrollIntoView({ behavior: 'smooth' }); });

  // ----- publicações -----
  const postsBox = $('[data-posts]', el);
  api.listPosts({ workerId: w.id, limit: 5 }).then((posts) => {
    if (!isCurrent()) return;
    if (!posts.length) { mount(postsBox, html`<p class="muted" style="margin:0">${mine ? html`Você ainda não publicou. <a href="#/feed">Publicar no feed</a>` : 'Nenhuma publicação ainda.'}</p>`); return; }
    mount(postsBox, html`<div class="profile-posts">${posts.map((p) => postCard(p))}</div>`);
    bindPosts(postsBox, ctx, posts, { openLightbox });
    api.viewPosts(posts.map((p) => p.id));
  }).catch(() => mount(postsBox, html`<p class="muted">Não foi possível carregar as publicações.</p>`));

  // ----- avaliações -----
  await renderReviews($('[data-reviews]', el), ctx, w, { mine, isCurrent });
  if (query?.get('aba') === 'avaliacoes') $('#avaliacoes', el)?.scrollIntoView();
}

async function renderReviews(box, ctx, w, { mine, isCurrent }) {
  let list = [];
  try { list = await api.listReviews(w.id); } catch (er) { mount(box, html`<p class="muted">${friendlyError(er)}</p>`); return; }
  if (!isCurrent()) return;
  const myReview = list.find((r) => r.is_mine);
  const avg = list.length ? list.reduce((a, r) => a + r.rating, 0) / list.length : 0;
  const dist = [5, 4, 3, 2, 1].map((n) => [n, list.filter((r) => r.rating === n).length]);

  mount(box, html`
    ${list.length ? html`<div class="rev-summary">
      <div class="rev-big"><b>${avg.toFixed(1).replace('.', ',')}</b>${stars(avg, { size: 18 })}<span class="muted small">${list.length} ${list.length === 1 ? 'avaliação' : 'avaliações'}</span></div>
      <div class="rev-bars">${dist.map(([n, c]) => html`<div><span>${n}</span>${icon('star', { size: 12 })}<i><em style="width:${list.length ? Math.round((c / list.length) * 100) : 0}%"></em></i><span class="muted">${c}</span></div>`)}</div>
    </div>` : html`<p class="muted" style="margin:0 0 12px">${mine ? 'Você ainda não recebeu avaliações. Peça para seus clientes avaliarem seu trabalho aqui!' : `Ninguém avaliou ${firstName(w.full_name)} ainda. Já contratou? Conte como foi!`}</p>`}
    ${mine ? '' : html`<div data-form-slot>${myReview ? '' : html`<button class="btn btn-primary btn-block" type="button" data-write>${icon('star', { size: 20 })} Avaliar ${firstName(w.full_name)}</button>`}</div>`}
    <ul class="review-list">${list.map((r) => html`<li data-rid="${r.id}">
      <div class="rev-head">${avatar(r.author_name, api.photoUrl(r.author_photo), 38)}
        <div><b>${r.author_worker_id ? html`<a href="#/profissional/${r.author_worker_id}">${r.author_name}</a>` : r.author_name}</b>${r.is_mine ? html` <span class="pill gray">você</span>` : ''}<br>
          ${stars(r.rating, { size: 14 })} <span class="muted small">${timeAgo(r.created_at)}</span></div></div>
      ${r.comment ? html`<p class="rev-text">${r.comment}</p>` : ''}
      ${r.reply ? html`<div class="rev-reply"><b>${icon('message-square', { size: 14 })} Resposta de ${firstName(w.full_name)}</b><p>${r.reply}</p></div>` : ''}
      <div class="rev-actions">
        ${r.is_mine ? html`<button class="btn btn-ghost btn-sm" type="button" data-edit="${r.id}">${icon('pencil', { size: 16 })} Editar</button>
          <button class="btn btn-ghost btn-sm" type="button" data-del="${r.id}">${icon('trash-2', { size: 16 })} Apagar</button>` : ''}
        ${mine ? html`<button class="btn btn-ghost btn-sm" type="button" data-reply="${r.id}">${icon('message-square', { size: 16 })} ${r.reply ? 'Editar resposta' : 'Responder'}</button>` : ''}
        ${ctx.state.admin && !r.is_mine ? html`<button class="btn btn-ghost btn-sm" type="button" data-del="${r.id}">${icon('trash-2', { size: 16 })} Remover (admin)</button>` : ''}
        ${r.is_mine ? '' : html`<button class="btn btn-ghost btn-sm" type="button" data-flag-rev="${r.id}">${icon('flag', { size: 16 })} Denunciar</button>`}
      </div>
    </li>`)}</ul>`);

  const reload = () => renderReviews(box, ctx, w, { mine, isCurrent });
  $('[data-write]', box)?.addEventListener('click', async () => {
    if (!(await ensureName(ctx))) return;
    reviewForm($('[data-form-slot]', box), w, null, reload);
  });
  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
    const r = list.find((x) => x.id === b.dataset.edit);
    const li = b.closest('li'); reviewForm(li, w, r, reload);
  }));
  box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    try { await api.deleteReview(b.dataset.del); toast('Avaliação apagada.', 'success'); reload(); } catch (er) { toast(friendlyError(er), 'error'); }
  }));
  box.querySelectorAll('[data-flag-rev]').forEach((b) => b.addEventListener('click', () => openSafetyMenu(ctx, 'review', b.dataset.flagRev, { onBlocked: reload })));
  box.querySelectorAll('[data-reply]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await ensureTerms(ctx))) return;
    const r = list.find((x) => x.id === b.dataset.reply);
    const slot = b.closest('li');
    slot.insertAdjacentHTML('beforeend', html`<form class="reply-form" novalidate>
      <textarea class="input" name="reply" rows="2" maxlength="600" placeholder="Agradeça ou explique algo ao cliente…">${r.reply ?? ''}</textarea>
      <div class="row"><button class="btn btn-primary btn-sm" type="submit">Salvar resposta</button></div></form>`.s);
    b.remove();
    const f = slot.querySelector('.reply-form'); f.reply.focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      await withBusy($('button', f), async () => {
        try { await api.replyReview(r.id, f.reply.value.trim()); toast('Resposta publicada.', 'success'); reload(); }
        catch (er) { toast(friendlyError(er), 'error'); }
      });
    });
  }));
}

function reviewForm(slot, w, existing, done) {
  let rating = existing?.rating ?? 0;
  mount(slot, html`<form class="review-form card" novalidate>
    <b>Sua nota para ${firstName(w.full_name)}</b>
    <div class="star-pick" role="radiogroup" aria-label="Nota de 1 a 5">${[1, 2, 3, 4, 5].map((n) =>
      html`<button type="button" role="radio" data-n="${n}" aria-checked="${String(n === rating)}" aria-label="${n} ${n === 1 ? 'estrela' : 'estrelas'}">${icon('star', { size: 34 })}</button>`)}</div>
    <label class="label" for="rv-c">Conte como foi o serviço <span class="opt">(opcional)</span></label>
    <textarea class="input" id="rv-c" name="comment" rows="3" maxlength="600" placeholder="Foi pontual? Caprichou? Indicaria?">${existing?.comment ?? ''}</textarea>
    <span class="field-error" data-err hidden role="alert"></span>
    <div class="row"><button class="btn btn-primary" type="submit">${existing ? 'Salvar' : 'Enviar avaliação'}</button>
      <button class="btn btn-ghost" type="button" data-cancel>Cancelar</button></div>
  </form>`);
  const f = $('form', slot), err = $('[data-err]', f);
  const paint = () => f.querySelectorAll('[data-n]').forEach((b) => { const n = Number(b.dataset.n); b.classList.toggle('on', n <= rating); b.setAttribute('aria-checked', String(n === rating)); });
  paint();
  f.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => { rating = Number(b.dataset.n); paint(); err.hidden = true; }));
  $('[data-cancel]', f).addEventListener('click', done);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!rating) { err.hidden = false; err.textContent = 'Toque nas estrelas para dar uma nota.'; return; }
    await withBusy($('button[type=submit]', f), async () => {
      try {
        await api.saveReview({ id: existing?.id, workerId: w.id, rating, comment: f.comment.value.trim() });
        toast(existing ? 'Avaliação atualizada.' : 'Obrigado pela avaliação!', 'success');
        done();
      } catch (er) { err.hidden = false; err.textContent = friendlyError(er); }
    }, 'Enviando…');
  });
}

export function openLightbox(urls, start) {
  let i = start;
  const box = document.createElement('div');
  box.className = 'lightbox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Foto ampliada');
  const draw = () => {
    box.innerHTML = `<button class="lb-close" aria-label="Fechar">${icon('x', { size: 26 }).s}</button>
      ${urls.length > 1 ? `<button class="lb-prev" aria-label="Foto anterior">${icon('chevron-left', { size: 28 }).s}</button><button class="lb-next" aria-label="Próxima foto">${icon('chevron-right', { size: 28 }).s}</button>` : ''}
      <img alt="Foto ${i + 1} de ${urls.length}">`;
    box.querySelector('img').src = urls[i];
    box.querySelector('.lb-close').onclick = close;
    box.querySelector('.lb-prev')?.addEventListener('click', (e) => { e.stopPropagation(); i = (i - 1 + urls.length) % urls.length; draw(); });
    box.querySelector('.lb-next')?.addEventListener('click', (e) => { e.stopPropagation(); i = (i + 1) % urls.length; draw(); });
    box.querySelector('.lb-close').focus();
  };
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey); document.body.classList.remove('modal-open'); };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') box.querySelector('.lb-prev')?.click();
    if (e.key === 'ArrowRight') box.querySelector('.lb-next')?.click();
  };
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  document.addEventListener('keydown', onKey);
  document.body.classList.add('modal-open');
  document.body.appendChild(box);
  draw();
}

function openReport(w) {
  const m = openModal(html`<h2 class="modal-title">Denunciar perfil</h2>
    <p class="muted">Conte o que aconteceu. A equipe do Conecta Manaus vai analisar. Você não precisa se identificar.</p>
    <form novalidate data-f>
      <div class="field"><label class="label" for="r-reason">Motivo</label>
        <select class="input" id="r-reason" name="reason">${REASONS.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select></div>
      <div class="field"><label class="label" for="r-det">O que aconteceu? <span class="opt">(opcional)</span></label>
        <textarea class="input" id="r-det" name="details" rows="3" maxlength="500"></textarea></div>
      <div class="field"><label class="label" for="r-contact">Seu contato <span class="opt">(opcional, se quiser que a gente responda)</span></label>
        <input class="input" id="r-contact" name="contact" maxlength="100" autocomplete="off"></div>
      <div class="field-error" data-err hidden role="alert"></div>
      <button class="btn btn-danger btn-block" type="submit">Enviar denúncia</button>
    </form>`, { title: 'Denunciar perfil' });
  const form = $('[data-f]', m.el);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await withBusy($('button[type=submit]', form), async () => {
      try {
        await api.reportWorker({ workerId: w.id, reason: form.reason.value, details: form.details.value.trim(), contact: form.contact.value.trim() });
        m.close();
        toast('Denúncia enviada. Obrigado por avisar!', 'success');
      } catch (err) {
        const box = $('[data-err]', m.el); box.hidden = false; box.textContent = friendlyError(err);
      }
    }, 'Enviando…');
  });
}
