// Entrar, criar conta, recuperar e redefinir senha.
import { html, icon, $, mount, toast, withBusy, openModal } from '../ui.js';
import * as api from '../api.js';
import { mountCaptcha } from '../captcha.js';
import { validateEmail, validatePassword, friendlyError } from '../utils.js';

function pwField(id, label, autocomplete) {
  return html`<div class="field">
    <label class="label" for="${id}">${label}</label>
    <div class="pw-wrap">
      <input class="input" id="${id}" name="${id}" type="password" autocomplete="${autocomplete}" minlength="6" required>
      <button class="pw-toggle" type="button" data-toggle="${id}" aria-label="Mostrar senha">${icon('eye', { size: 22 })}</button>
    </div>
    <span class="field-error" data-err="${id}" hidden></span>
  </div>`;
}

function setErr(root, name, msg) {
  const el = $(`[data-err="${name}"]`, root);
  const input = $(`[name="${name}"]`, root);
  if (el) { el.hidden = !msg; el.textContent = msg ?? ''; }
  if (input) { input.classList.toggle('invalid', !!msg); input.setAttribute('aria-invalid', msg ? 'true' : 'false'); }
}

/**
 * Cartão de autenticação com abas Entrar / Criar conta.
 * @param {HTMLElement} el   onde desenhar
 * @param {object} opts      { mode:'login'|'signup', title, intro, allowSignup, onAuthed(session) }
 */
export function renderAuthCard(el, { mode = 'login', title, intro, allowSignup = true, onAuthed } = {}) {
  let current = mode;
  const draw = () => {
    mount(el, html`<div class="card auth-card route-enter">
      ${title ? html`<h1 style="font-size:1.45rem">${title}</h1>` : ''}
      ${intro ? html`<p class="muted">${intro}</p>` : ''}
      ${allowSignup ? html`<div class="tabs" role="tablist">
        <button type="button" role="tab" data-mode="login" aria-selected="${String(current === 'login')}">Já tenho conta</button>
        <button type="button" role="tab" data-mode="signup" aria-selected="${String(current === 'signup')}">Criar conta</button>
      </div>` : ''}
      <form novalidate data-form>
        <div class="field">
          <label class="label" for="email">Seu e-mail</label>
          <input class="input" id="email" name="email" type="email" inputmode="email" autocomplete="${current === 'login' ? 'username' : 'email'}" autocapitalize="none" placeholder="exemplo@gmail.com" required>
          <span class="field-error" data-err="email" hidden></span>
        </div>
        ${pwField('password', current === 'login' ? 'Sua senha' : 'Crie uma senha (mínimo 8 letras e números)', current === 'login' ? 'current-password' : 'new-password')}
        ${current === 'signup' ? html`<label class="check-row" style="margin:4px 0 12px"><input type="checkbox" name="terms" data-terms>
          <span>Tenho 18 anos ou mais e aceito os <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a> e a <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a>.</span></label>
          <span class="field-error" data-err="terms" hidden></span>` : ''}
        <div class="captcha-box" data-captcha></div>
        <div class="field-error" data-err="form" hidden role="alert"></div>
        <button class="btn btn-primary btn-xl btn-block" type="submit">${current === 'login' ? 'ENTRAR' : 'CRIAR MINHA CONTA'}</button>
        ${current === 'login' ? html`<p class="center" style="margin-top:14px"><button class="btn btn-ghost btn-sm" type="button" data-forgot>Esqueci minha senha</button></p>` : ''}
        ${current === 'signup' ? html`<p class="hint center" style="margin-top:12px">É grátis. Seu e-mail não aparece para os clientes.</p>` : ''}
      </form></div>`);
    bind();
  };

  const bind = () => {
    el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { current = b.dataset.mode; draw(); $('#email', el)?.focus(); }));
    el.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
      const input = $(`#${b.dataset.toggle}`, el);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.setAttribute('aria-label', show ? 'Esconder senha' : 'Mostrar senha');
      mount(b, icon(show ? 'eye-off' : 'eye', { size: 22 }));
    }));
    $('[data-forgot]', el)?.addEventListener('click', () => forgotPasswordDialog($('#email', el)?.value));
    const form = $('[data-form]', el);
    const cap = mountCaptcha($('[data-captcha]', el));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = form.email.value.trim();
      const password = form.password.value;
      const eErr = validateEmail(email);
      const pErr = current === 'signup' ? validatePassword(password) : (password ? null : 'Digite sua senha.');
      const tErr = current === 'signup' && !form.terms?.checked ? 'Para criar a conta, aceite os Termos de Uso.' : null;
      setErr(el, 'email', eErr); setErr(el, 'password', pErr); setErr(el, 'terms', tErr); setErr(el, 'form', null);
      if (eErr || pErr || tErr) { (eErr ? form.email : pErr ? form.password : form.terms).focus(); return; }
      if (current === 'signup') { try { localStorage.setItem('pc.termsPending', api.TERMS_VERSION); } catch { /* ok */ } }
      await withBusy($('button[type=submit]', form), async () => {
        try {
          const ct = await cap.token();
          if (current === 'login') {
            const session = await api.signIn(email, password, ct);
            toast('Bem-vindo(a)!', 'success');
            onAuthed?.(session);
          } else {
            const r = await api.signUp(email, password, ct);
            if (r.needsConfirmation) {
              renderCodeCard(el, { email, onVerified: (session) => { toast('E-mail confirmado!', 'success'); onAuthed?.(session); }, onBack: () => { current = 'login'; draw(); } });
            } else {
              toast('Conta criada com sucesso!', 'success');
              onAuthed?.(r.session);
            }
          }
        } catch (err) {
          if (current === 'login' && /email not confirmed|email_not_confirmed/i.test(String(err?.message) + String(err?.code))) {
            try { cap.reset(); await api.resendSignupCode(email, await cap.token()); } catch { /* o limite de envios pode bloquear; a pessoa ainda pode digitar o último código */ }
            renderCodeCard(el, { email, notice: 'Seu e-mail ainda não foi confirmado. Enviamos um código novo.', onVerified: (session) => { toast('E-mail confirmado!', 'success'); onAuthed?.(session); }, onBack: () => { current = 'login'; draw(); } });
            return;
          }
          setErr(el, 'form', friendlyError(err));
        } finally { cap.reset(); }
      }, current === 'login' ? 'Entrando…' : 'Criando conta…');
    });
  };
  draw();
}

/** Tela "digite o código de 6 dígitos" enviado por e-mail. */
export function renderCodeCard(el, { email, notice, onVerified, onBack }) {
  mount(el, html`<div class="card auth-card route-enter">
    <div class="success-hero" style="padding:6px 0 4px"><div class="big-ico">${icon('mail', { size: 40 })}</div>
      <h2>Digite o código</h2>
      <p class="muted" style="margin:0">${notice ?? 'Enviamos um código de 6 números para'} <b>${email}</b>.<br>Abra o seu e-mail e digite aqui. Olhe também o spam.</p></div>
    <form novalidate data-code-form style="margin-top:14px">
      <div class="field"><label class="label" for="code">Código de 6 números</label>
        <input class="input" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" placeholder="000000" style="font-size:2rem;letter-spacing:.5em;text-align:center;font-weight:800">
        <span class="field-error" data-err="code" hidden role="alert"></span></div>
      <button class="btn btn-primary btn-xl btn-block" type="submit">CONFIRMAR</button>
    </form>
    <div class="captcha-box" data-captcha></div>
    <div class="row" style="margin-top:12px;justify-content:center">
      <button class="btn btn-ghost btn-sm" type="button" data-resend disabled>Reenviar código</button>
      <button class="btn btn-ghost btn-sm" type="button" data-back>Voltar</button></div></div>`);
  const form = $('[data-code-form]', el), input = $('#code', el), resend = $('[data-resend]', el);
  const cap = mountCaptcha($('[data-captcha]', el));
  input.focus();
  let left = 60, timer;
  const tick = () => {
    resend.disabled = left > 0; resend.textContent = left > 0 ? `Reenviar código (${left}s)` : 'Reenviar código';
    if (left > 0) { left -= 1; timer = setTimeout(tick, 1000); }
  };
  tick();
  const verify = async () => {
    const code = input.value.replace(/\D/g, '');
    if (code.length !== 6) { setErr(el, 'code', 'Digite os 6 números do código.'); return; }
    setErr(el, 'code', null);
    await withBusy($('button[type=submit]', form), async () => {
      try {
        const session = await api.verifySignupCode(email, code);
        clearTimeout(timer);
        onVerified?.(session);
      } catch (err) { setErr(el, 'code', friendlyError(err)); input.select(); }
    }, 'Confirmando…');
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); verify(); });
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 6); setErr(el, 'code', null); if (input.value.length === 6) verify(); });
  resend.addEventListener('click', async () => {
    resend.disabled = true;
    try { await api.resendSignupCode(email, await cap.token()); toast('Código novo enviado!', 'success'); left = 60; tick(); input.value = ''; input.focus(); }
    catch (err) { toast(friendlyError(err), 'error'); left = 15; tick(); }
    finally { cap.reset(); }
  });
  $('[data-back]', el).addEventListener('click', () => { clearTimeout(timer); onBack?.(); });
}

export function forgotPasswordDialog(prefill = '') {
  const m = openModal(html`<h2 class="modal-title">Esqueci minha senha</h2>
    <p class="muted">Digite seu e-mail. Vamos enviar um link para você criar uma senha nova.</p>
    <form novalidate data-f>
      <div class="field"><label class="label" for="fp-email">Seu e-mail</label>
        <input class="input" id="fp-email" name="email" type="email" inputmode="email" autocapitalize="none" autocomplete="email">
        <span class="field-error" data-err="email" hidden></span></div>
      <div class="captcha-box" data-captcha></div>
      <button class="btn btn-primary btn-block" type="submit">Enviar link</button>
    </form>`, { title: 'Esqueci minha senha' });
  const form = $('[data-f]', m.el);
  const cap = mountCaptcha($('[data-captcha]', m.el));
  form.email.value = prefill ?? '';
  form.email.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const err = validateEmail(email);
    setErr(m.el, 'email', err);
    if (err) return;
    await withBusy($('button[type=submit]', form), async () => {
      try {
        await api.sendPasswordReset(email, await cap.token());
        mount(m.el, html`<div class="success-hero"><div class="big-ico">${icon('mail', { size: 40 })}</div>
          <h2>Pronto!</h2><p class="muted">Se este e-mail tiver cadastro, você vai receber o link em instantes. Olhe também a caixa de spam.</p>
          <button class="btn btn-primary" type="button" data-close>Entendi</button></div>`);
        $('[data-close]', m.el).addEventListener('click', () => m.close());
      } catch (er) { setErr(m.el, 'email', friendlyError(er)); cap.reset(); }
    }, 'Enviando…');
  });
}

// ---------- Página #/entrar ----------
export async function loginView({ el, ctx, query }) {
  const next = query.get('next') || '/minha-conta';
  if (ctx.state.user) { ctx.navigate(next, { replace: true }); return; }
  mount(el, html`<div class="container"><div data-auth></div></div>`);
  renderAuthCard($('[data-auth]', el), {
    mode: 'login', title: 'Entrar', intro: 'Entre ou crie sua conta grátis. Clientes também podem ter conta para seguir, avaliar e conversar com os profissionais.',
    onAuthed: () => ctx.navigate(next, { replace: true }),
  });
}

// ---------- Página #/nova-senha (vinda do link do e-mail) ----------
export async function resetPasswordView({ el, ctx }) {
  mount(el, html`<div class="container"><div class="card auth-card route-enter">
    <h1 style="font-size:1.45rem">Criar nova senha</h1>
    <form novalidate data-f>
      ${pwField('password', 'Nova senha (mínimo 8 letras e números)', 'new-password')}
      <div class="field-error" data-err="form" hidden role="alert"></div>
      <button class="btn btn-primary btn-xl btn-block" type="submit">SALVAR NOVA SENHA</button>
    </form></div></div>`);
  const form = $('[data-f]', el);
  el.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const input = $(`#${b.dataset.toggle}`, el); input.type = input.type === 'password' ? 'text' : 'password';
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = validatePassword(form.password.value);
    setErr(el, 'password', err);
    if (err) return;
    await withBusy($('button[type=submit]', form), async () => {
      try {
        await api.updatePassword(form.password.value);
        toast('Senha alterada!', 'success');
        ctx.navigate('/minha-conta', { replace: true });
      } catch (er) { setErr(el, 'form', friendlyError(er)); }
    }, 'Salvando…');
  });
}
