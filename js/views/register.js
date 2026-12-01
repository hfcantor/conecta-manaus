// Cadastro / edição do trabalhador ("CADASTRE SEU SERVIÇO")
import { html, icon, mount, $, $$, toast, errorState } from '../ui.js';
import { bairroOptions } from '../components.js';
import * as api from '../api.js';
import { renderAuthCard } from './auth.js';
import {
  COMMUNITIES, ZONES, normalizeWhatsapp, maskPhone, formatWhatsapp, validateFullName, compressImage, friendlyError,
} from '../utils.js';

const MAX_PHOTOS = 12;
const OTHER = '__other__';

/**
 * Desenha o formulário completo.
 * mode: 'self' (próprio trabalhador) | 'admin' (administrador editando outro cadastro)
 */
export async function renderWorkerForm(el, { existing, ownerId, mode = 'self', catalog, onSaved }) {
  const isEdit = !!existing;
  const st = {
    avatarBlob: null,
    avatarUrl: existing?.photo_path ? api.photoUrl(existing.photo_path) : null,
    services: [...(existing?.services ?? [])],
    keep: (existing?.photos ?? []).map((p) => ({ ...p, url: api.photoUrl(p.path) })),
    removeIds: [],
    added: [],       // { blob, url }
    busy: 0,         // compressões em andamento
  };

  // profissão atual -> categoria/lista
  const catOf = (id) => catalog.find((c) => c.id === id);
  let selCat = existing?.category_id ?? '';
  let profValue = '';
  let customText = '';
  if (existing) {
    const inList = catOf(selCat)?.professions.find((p) => p.id === existing.profession_id || p.name === existing.profession);
    if (inList && !existing.custom_profession) profValue = inList.id; else { profValue = OTHER; customText = existing.profession; }
  }
  const serves = new Set(existing?.serves_communities ?? []);

  const profOptions = () => (catOf(selCat)?.professions ?? []).filter((p) => p.active || p.id === profValue)
    .map((p) => html`<option value="${p.id}" ${p.id === profValue ? 'selected' : ''}>${p.name}</option>`);

  mount(el, html`<form class="card form-card route-enter" novalidate data-form autocomplete="on">
    <div class="form-section">
      <h3><span class="step-dot">1</span> Sua foto</h3>
      <div class="avatar-picker">
        <div class="avatar-preview" data-avatar-preview aria-hidden="true">${st.avatarUrl ? html`<img src="${st.avatarUrl}" alt="">` : icon('camera', { size: 38 })}</div>
        <div class="stack" style="flex:1;min-width:200px">
          <label class="btn btn-outline file-btn">${icon('camera', { size: 22 })} <span data-avatar-label>${st.avatarUrl ? 'Trocar foto' : 'Escolher foto'}</span>
            <input type="file" accept="image/*" data-avatar aria-label="Escolher foto de perfil"></label>
          <span class="hint">Foto do seu rosto, de frente e com boa luz. Clientes confiam mais em perfis com foto.</span>
          <span class="field-error" data-err="avatar" hidden></span>
        </div>
      </div>
    </div>

    <div class="form-section">
      <h3><span class="step-dot">2</span> Quem é você</h3>
      <div class="field"><label class="label" for="f-name">Nome completo</label>
        <input class="input" id="f-name" name="full_name" autocomplete="name" maxlength="120" placeholder="Ex.: João da Silva" value="${existing?.full_name ?? ''}">
        <span class="field-error" data-err="full_name" hidden></span></div>
      <div class="field"><label class="label" for="f-com">Em qual bairro você mora?</label>
        <select class="input" id="f-com" name="community"><option value="">Escolha o seu bairro…</option>${bairroOptions(existing?.community ?? '')}</select>
        <span class="field-error" data-err="community" hidden></span></div>
    </div>

    <div class="form-section">
      <h3><span class="step-dot">3</span> Seu trabalho</h3>
      <div class="field"><label class="label" for="f-cat">Categoria</label>
        <select class="input" id="f-cat" name="category_id"><option value="">Escolha a categoria…</option>
          ${catalog.map((c) => html`<option value="${c.id}" ${c.id === selCat ? 'selected' : ''}>${c.name}</option>`)}</select>
        <span class="field-error" data-err="category_id" hidden></span></div>
      <div class="field"><label class="label" for="f-prof">Profissão</label>
        <select class="input" id="f-prof" name="profession_sel" ${selCat ? '' : 'disabled'}>
          <option value="">${selCat ? 'Escolha a profissão…' : 'Escolha a categoria primeiro'}</option>
          ${profOptions()}
          <option value="${OTHER}" ${profValue === OTHER ? 'selected' : ''}>Outra profissão (não está na lista)</option></select>
        <span class="field-error" data-err="profession_sel" hidden></span></div>
      <div class="field" data-custom-wrap ${profValue === OTHER ? '' : 'hidden'}><label class="label" for="f-custom">Qual é a sua profissão?</label>
        <input class="input" id="f-custom" name="custom_profession" maxlength="60" placeholder="Ex.: Soldador, Costureira, Chaveiro…" value="${customText}">
        <span class="field-error" data-err="custom_profession" hidden></span></div>
      <div class="field"><span class="label" id="l-serves">Em quais bairros você atende?</span>
        <button class="btn btn-outline btn-sm" type="button" data-all style="justify-self:start">${icon('map-pin', { size: 18 })} Atendo em toda Manaus</button>
        <div class="zones" role="group" aria-labelledby="l-serves">
          ${Object.entries(ZONES).map(([z, bs]) => html`<details class="zone" ${bs.some((b) => serves.has(b)) ? 'open' : ''}>
            <summary><b>Zona ${z}</b> <span class="muted small" data-zcount="${z}"></span>
              <button class="btn btn-ghost btn-sm" type="button" data-zone="${z}">Marcar a zona toda</button></summary>
            <div class="choice-grid">${bs.map((c) => html`<label class="choice check"><input type="checkbox" name="serves" value="${c}" data-z="${z}" ${serves.has(c) ? 'checked' : ''}><span>${c}</span></label>`)}</div>
          </details>`)}
        </div>
        <span class="field-error" data-err="serves" hidden></span></div>
      <div class="field"><label class="label" for="f-desc">Descrição dos seus serviços</label>
        <textarea class="input" id="f-desc" name="description" rows="5" maxlength="1000" placeholder="Conte o que você faz, há quanto tempo trabalha, se leva material, horários…">${existing?.description ?? ''}</textarea>
        <div class="counter"><span data-count>0</span>/1000</div>
        <span class="field-error" data-err="description" hidden></span></div>
      <div class="field"><label class="label" for="f-serv">Serviços oferecidos <span class="opt">(opcional)</span></label>
        <div class="tag-input" data-tags>
          <input id="f-serv" data-tag-input maxlength="40" placeholder="Digite um serviço e toque em Adicionar" enterkeyhint="done" autocomplete="off">
          <button class="btn btn-outline btn-sm" type="button" data-tag-add>Adicionar</button>
        </div>
        <span class="hint">Ex.: reboco, assentar piso, muro, laje. Até 15 itens.</span>
        <span class="field-error" data-err="services" hidden></span></div>
    </div>

    <div class="form-section">
      <h3><span class="step-dot">4</span> Contato</h3>
      <div class="field"><label class="label" for="f-wa">WhatsApp com DDD</label>
        <input class="input" id="f-wa" name="whatsapp" type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="(92) 99999-9999" maxlength="16" value="${existing ? formatWhatsapp(existing.whatsapp) : ''}">
        <span class="hint">É para este número que o cliente vai mandar mensagem. Confira com atenção.</span>
        <span class="field-error" data-err="whatsapp" hidden></span><span class="pill" data-wa-ok hidden>${icon('circle-check', { size: 14 })} Número válido</span></div>
    </div>

    <div class="form-section">
      <h3><span class="step-dot">5</span> Fotos dos seus trabalhos <span class="opt muted" style="font-weight:600;font-size:.85rem">(opcional)</span></h3>
      <p class="hint" style="margin-top:-6px">Mostre serviços que você já fez. Até ${MAX_PHOTOS} fotos.</p>
      <div class="photo-grid" data-photos></div>
      <span class="field-error" data-err="photos" hidden></span>
    </div>

    ${mode === 'self' && !isEdit ? html`<div class="form-section"><label class="choice check"><input type="checkbox" name="consent"><span style="font-weight:600;font-size:.95rem;align-items:flex-start;min-height:0;line-height:1.35">Declaro que as informações são verdadeiras e autorizo mostrar meu nome, foto, descrição e WhatsApp publicamente no Conecta Manaus.</span></label>
      <span class="field-error" data-err="consent" hidden></span></div>` : ''}

    ${isEdit && mode === 'self' && existing.status === 'approved' ? html`<div class="alert">${icon('info')}<p>Seu perfil já está no ar. Se você trocar o <b>nome</b> ou o <b>WhatsApp</b>, ele volta para análise antes de aparecer de novo.</p></div>` : ''}
    <div class="field-error" data-err="form" hidden role="alert"></div>
    <p class="hint center" data-progress hidden></p>
    <button class="btn btn-primary btn-xl btn-block" type="submit" data-submit>${icon('circle-check', { size: 26 })} ${isEdit ? 'SALVAR ALTERAÇÕES' : 'CONCLUIR CADASTRO'}</button>
  </form>`);

  const form = $('[data-form]', el);

  // ----- helpers de erro -----
  const err = (name, msg) => {
    const box = $(`[data-err="${name}"]`, form);
    if (box) { box.hidden = !msg; box.textContent = msg ?? ''; }
    const input = form.elements[name];
    if (input && input.classList) { input.classList.toggle('invalid', !!msg); if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
  };

  // ----- avatar -----
  $('[data-avatar]', form).addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    err('avatar', null);
    st.busy++;
    try {
      const blob = await compressImage(file, { maxSize: 640, quality: 0.85 });
      if (st.avatarUrl?.startsWith('blob:')) URL.revokeObjectURL(st.avatarUrl);
      st.avatarBlob = blob; st.avatarUrl = URL.createObjectURL(blob);
      mount($('[data-avatar-preview]', form), html`<img src="${st.avatarUrl}" alt="">`);
      $('[data-avatar-label]', form).textContent = 'Trocar foto';
    } catch (ex) { err('avatar', ex.message || friendlyError(ex)); }
    finally { st.busy--; }
  });

  // ----- categoria / profissão -----
  const catSel = form.category_id, profSel = form.profession_sel, customWrap = $('[data-custom-wrap]', form);
  catSel.addEventListener('change', () => {
    selCat = catSel.value; profValue = '';
    profSel.disabled = !selCat;
    mount(profSel, html`<option value="">${selCat ? 'Escolha a profissão…' : 'Escolha a categoria primeiro'}</option>${profOptions()}<option value="${OTHER}">Outra profissão (não está na lista)</option>`);
    customWrap.hidden = true;
    err('category_id', null);
  });
  profSel.addEventListener('change', () => {
    profValue = profSel.value; customWrap.hidden = profValue !== OTHER;
    err('profession_sel', null);
    if (profValue === OTHER) form.custom_profession.focus();
  });

  // ----- comunidades -----
  form.addEventListener('change', (e) => {
    if (e.target.name === 'community') {
      err('community', null);
      // marca a comunidade onde mora como atendida (conveniência)
      const box = $(`input[name=serves][value="${e.target.value}"]`, form);
      if (box && !$$('input[name=serves]:checked', form).length) { box.checked = true; err('serves', null); }
    }
    if (e.target.name === 'serves') err('serves', null);
  });
  const zcount = () => Object.keys(ZONES).forEach((z) => { const all = $$(`input[data-z="${z}"]`, form), n = all.filter((c) => c.checked).length;
    const el = $(`[data-zcount="${z}"]`, form); if (el) el.textContent = n ? `(${n} de ${all.length})` : ''; });
  $('[data-all]', form).addEventListener('click', () => { $$('input[name=serves]', form).forEach((c) => { c.checked = true; }); err('serves', null); zcount(); });
  $$('[data-zone]', form).forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); const z = b.dataset.zone; const all = $$(`input[data-z="${z}"]`, form);
    const on = !all.every((c) => c.checked); all.forEach((c) => { c.checked = on; }); b.closest('details').open = true; err('serves', null); zcount(); }));
  form.addEventListener('change', (e) => { if (e.target.name === 'serves') zcount(); });
  zcount();
  // quem mora no bairro já atende nele
  form.community.addEventListener('change', () => { const c = $(`input[name=serves][value="${form.community.value}"]`, form); if (c && !c.checked) { c.checked = true; c.closest('details').open = true; zcount(); } });

  // ----- descrição -----
  const desc = form.description, counter = $('[data-count]', form);
  const upd = () => { counter.textContent = desc.value.length; };
  desc.addEventListener('input', () => { upd(); err('description', null); }); upd();

  // ----- serviços (tags) -----
  const tagsBox = $('[data-tags]', form), tagInput = $('[data-tag-input]', form);
  const drawTags = () => {
    $$('.tag', tagsBox).forEach((t) => t.remove());
    tagsBox.insertAdjacentHTML('afterbegin', st.services.map((s, i) => html`<span class="tag">${s}<button type="button" data-rm-tag="${i}" aria-label="Remover ${s}">${icon('x', { size: 14 })}</button></span>`.s).join(''));
  };
  const addTag = () => {
    const v = tagInput.value.trim().replace(/\s+/g, ' ').replace(/,+$/, '');
    if (!v) return;
    if (st.services.length >= 15) { err('services', 'Máximo de 15 serviços.'); return; }
    if (!st.services.some((s) => s.toLowerCase() === v.toLowerCase())) st.services.push(v.slice(0, 40));
    tagInput.value = ''; err('services', null); drawTags();
  };
  tagInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } });
  $('[data-tag-add]', form).addEventListener('click', () => { addTag(); tagInput.focus(); });
  tagsBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm-tag]'); if (!b) return;
    st.services.splice(Number(b.dataset.rmTag), 1); drawTags();
  });
  drawTags();

  // ----- WhatsApp -----
  const wa = form.whatsapp, waOk = $('[data-wa-ok]', form);
  wa.addEventListener('input', () => { wa.value = maskPhone(wa.value); err('whatsapp', null); waOk.hidden = true; });
  wa.addEventListener('blur', () => {
    if (!wa.value.trim()) return;
    const r = normalizeWhatsapp(wa.value);
    if (!r.ok) { err('whatsapp', r.error); waOk.hidden = true; } else { err('whatsapp', null); waOk.hidden = false; }
  });
  if (existing) waOk.hidden = false;

  // ----- galeria -----
  const photosBox = $('[data-photos]', form);
  const total = () => st.keep.filter((p) => !st.removeIds.includes(p.id)).length + st.added.length;
  const drawPhotos = () => {
    const items = [
      ...st.keep.filter((p) => !st.removeIds.includes(p.id)).map((p) => html`<div class="photo-item"><img src="${p.url}" alt="Foto de trabalho" loading="lazy"><button type="button" data-rm-old="${p.id}" aria-label="Remover foto">${icon('trash-2', { size: 18 })}</button></div>`),
      ...st.added.map((p, i) => html`<div class="photo-item"><img src="${p.url}" alt="Nova foto de trabalho"><button type="button" data-rm-new="${i}" aria-label="Remover foto">${icon('trash-2', { size: 18 })}</button></div>`),
      total() < MAX_PHOTOS ? html`<label class="photo-add">${icon('plus', { size: 28 })}<span>Adicionar fotos</span><input type="file" accept="image/*" multiple data-add-photos aria-label="Adicionar fotos de trabalhos"></label>` : '',
    ];
    mount(photosBox, html`${items}`);
  };
  photosBox.addEventListener('click', (e) => {
    const o = e.target.closest('[data-rm-old]'); const n = e.target.closest('[data-rm-new]');
    if (o) { st.removeIds.push(o.dataset.rmOld); drawPhotos(); }
    if (n) { const [p] = st.added.splice(Number(n.dataset.rmNew), 1); URL.revokeObjectURL(p.url); drawPhotos(); }
  });
  photosBox.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-add-photos]')) return;
    const files = Array.from(e.target.files ?? []); e.target.value = '';
    err('photos', null);
    const room = MAX_PHOTOS - total();
    if (files.length > room) err('photos', `Você pode ter no máximo ${MAX_PHOTOS} fotos. Foram adicionadas só as primeiras.`);
    st.busy++;
    try {
      for (const file of files.slice(0, Math.max(0, room))) {
        try { const blob = await compressImage(file, { maxSize: 1400, quality: 0.8 }); st.added.push({ blob, url: URL.createObjectURL(blob) }); }
        catch (ex) { err('photos', ex.message || friendlyError(ex)); }
      }
    } finally { st.busy--; drawPhotos(); }
  });
  drawPhotos();

  // ----- validação -----
  function validate() {
    const errors = {};
    const set = (k, m) => { errors[k] = m; };
    if (!st.avatarUrl) set('avatar', 'Escolha uma foto de perfil.');
    const nameErr = validateFullName(form.full_name.value);
    if (nameErr) set('full_name', nameErr);
    if (!form.community.value) set('community', 'Escolha o bairro onde você mora.');
    if (!catSel.value) set('category_id', 'Escolha a categoria.');
    if (!profSel.value) set('profession_sel', 'Escolha a profissão.');
    if (profSel.value === OTHER) {
      const c = form.custom_profession.value.trim();
      if (c.length < 2) set('custom_profession', 'Digite a sua profissão.');
      else if (c.length > 60) set('custom_profession', 'Nome da profissão muito longo.');
    }
    if (!$$('input[name=serves]:checked', form).length) set('serves', 'Escolha pelo menos uma comunidade onde você atende.');
    const d = desc.value.trim();
    if (d.length < 10) set('description', 'Descreva seus serviços (mínimo 10 letras).');
    const waR = normalizeWhatsapp(wa.value);
    if (!waR.ok) set('whatsapp', waR.error);
    if (form.consent && !form.consent.checked) set('consent', 'Marque a caixa para continuar.');
    return { errors, waDigits: waR.digits };
  }

  const clearAllErrors = () => $$('[data-err]', form).forEach((b) => { b.hidden = true; b.textContent = ''; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAllErrors();
    $$('.invalid', form).forEach((x) => x.classList.remove('invalid'));
    const { errors, waDigits } = validate();
    const keys = Object.keys(errors);
    if (keys.length) {
      keys.forEach((k) => err(k, errors[k]));
      const first = $(`[data-err="${keys[0]}"]`, form);
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (form.elements[keys[0]] ?? first)?.focus?.({ preventScroll: true });
      toast('Confira os campos marcados em vermelho.', 'error');
      return;
    }
    const btn = $('[data-submit]', form), prog = $('[data-progress]', form);
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    const oldBtn = btn.innerHTML;
    btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Enviando…';
    prog.hidden = false; prog.textContent = 'Preparando suas fotos…';
    try {
      while (st.busy > 0) await new Promise((r) => setTimeout(r, 100));
      const isOther = profSel.value === OTHER;
      const prof = isOther ? null : catOf(catSel.value)?.professions.find((p) => p.id === profSel.value);
      const fields = {
        full_name: form.full_name.value.trim().replace(/\s+/g, ' '),
        profession: isOther ? form.custom_profession.value.trim().replace(/\s+/g, ' ') : prof.name,
        profession_id: isOther ? null : prof.id,
        category_id: catSel.value,
        custom_profession: isOther,
        community: form.community.value,
        serves_communities: COMMUNITIES.filter((c) => $(`input[name=serves][value="${c}"]`, form).checked),
        description: desc.value.trim(),
        services: st.services,
        whatsapp: waDigits,
      };
      prog.textContent = st.added.length || st.avatarBlob ? 'Enviando fotos… isso pode levar alguns segundos.' : 'Salvando…';
      const result = await api.saveWorker({
        existing, ownerId, fields, avatarBlob: st.avatarBlob,
        newPhotos: st.added.map((p) => p.blob), removePhotoIds: st.removeIds, currentPhotos: st.keep,
      });
      st.added.forEach((p) => URL.revokeObjectURL(p.url));
      result.warnings.forEach((w) => toast(w, 'error'));
      await onSaved?.(result.worker, { created: !isEdit });
    } catch (ex) {
      const msg = friendlyError(ex);
      err('form', msg);
      $('[data-err="form"]', form).scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast(msg, 'error');
      btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = oldBtn; prog.hidden = true;
    }
  });
}

// ---------------------------------------------------------------------
// Página #/cadastrar
// ---------------------------------------------------------------------
export async function registerView({ el, ctx, isCurrent }) {
  const intro = html`<section class="page-head container"><h1>CADASTRE SEU SERVIÇO</h1>
    <p class="muted">Grátis e rápido. Seu perfil aparece para clientes de toda Manaus e eles chamam direto no seu WhatsApp.</p></section>`;

  if (!ctx.state.user) {
    mount(el, html`${intro}<div class="container"><div data-auth></div>
      <p class="hint center">Primeiro você cria uma conta (e-mail e senha). Depois preenche o cadastro do seu serviço.</p></div>`);
    renderAuthCard($('[data-auth]', el), {
      mode: 'signup', title: 'Passo 1: crie sua conta', intro: 'Com a conta você pode editar seu cadastro quando quiser.',
      onAuthed: () => ctx.rerender(),
    });
    return;
  }

  mount(el, html`<div class="container"><div class="loading-screen"><span class="spinner" role="status" aria-label="Carregando"></span></div></div>`);
  let catalog, existing;
  try {
    catalog = await api.getCatalog();
    const mine = await api.getMyWorker(ctx.state.user.id);
    existing = mine ? await api.getWorkerFull(mine.id) : null;
  } catch (e) {
    if (!isCurrent()) return;
    mount(el, html`<div class="container">${errorState(friendlyError(e))}</div>`);
    $('[data-retry]', el)?.addEventListener('click', () => ctx.rerender());
    return;
  }
  if (!isCurrent()) return;

  const head = existing
    ? html`<section class="page-head container"><h1>Editar meu cadastro</h1><p class="muted">Atualize suas informações quando quiser.</p></section>`
    : intro;
  mount(el, html`${head}<div class="container"><div data-form-host></div></div>`);
  await renderWorkerForm($('[data-form-host]', el), {
    existing, ownerId: ctx.state.user.id, mode: 'self', catalog,
    onSaved: async (worker, { created }) => {
      if (created) {
        mount(el, html`<div class="container"><div class="card success-hero route-enter" style="margin-top:20px">
          <div class="big-ico">${icon('circle-check', { size: 46 })}</div>
          <h1 style="font-size:1.6rem">Cadastro enviado!</h1>
          <p class="muted" style="max-width:36ch">Nossa equipe vai conferir suas informações. Assim que for aprovado, seu perfil aparece para todo mundo. Você pode acompanhar em <b>Minha conta</b>.</p>
          <div class="row" style="width:100%;max-width:420px"><a class="btn btn-primary" href="#/minha-conta">Ver minha conta</a><a class="btn btn-outline" href="#/profissional/${worker.id}">Ver meu perfil</a></div></div></div>`);
        window.scrollTo({ top: 0 });
      } else {
        toast(worker.status === 'pending' ? 'Alterações salvas. Seu perfil voltou para análise.' : 'Alterações salvas!', 'success');
        ctx.navigate('/minha-conta');
      }
    },
  });
}
