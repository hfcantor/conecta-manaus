// Caixa de sugestões (#/sugestoes): a comunidade fala direto com o administrador
import { html, icon, mount, $, toast, withBusy } from '../ui.js';
import * as api from '../api.js';
import { requireLogin, ensureName, ensureTerms } from '../social.js';
import { friendlyError } from '../utils.js';

export async function sugestoesView({ el, ctx }) {
  mount(el, html`<div class="container feed-wrap route-enter">
    <div class="page-head"><h1>${icon('message-square', { size: 28 })} Sugestões</h1>
      <p class="muted">Tem uma ideia, encontrou um problema ou quer elogiar? Escreva aqui. Só o administrador lê.</p></div>
    <form class="card block" data-sf novalidate style="margin-top:0">
      <label class="field"><span class="label">Sobre o quê?</span>
        <select class="input" name="kind"><option value="ideia">Tenho uma ideia</option><option value="problema">Encontrei um problema</option><option value="elogio">Quero elogiar</option></select></label>
      <label class="field"><span class="label">Sua mensagem</span>
        <textarea class="input" name="body" rows="5" maxlength="500" placeholder="Conte com suas palavras…"></textarea>
        <span class="muted small" data-count>0/500</span></label>
      <button class="btn btn-primary btn-block" type="submit">${icon('send', { size: 20 })} Enviar</button>
    </form></div>`);
  const f = $('[data-sf]', el);
  f.body.addEventListener('input', () => { $('[data-count]', el).textContent = `${f.body.value.length}/500`; });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = f.body.value.trim();
    if (text.length < 5) { toast('Escreva um pouco mais.', 'error'); f.body.focus(); return; }
    if (!requireLogin(ctx, 'Entre para enviar sua sugestão.')) return;
    if (!(await ensureName(ctx)) || !(await ensureTerms(ctx))) return;
    await withBusy($('button[type=submit]', f), async () => {
      try { await api.sendSuggestion(f.kind.value, text); toast('Obrigado! Sua mensagem foi enviada.', 'success'); f.reset(); $('[data-count]', el).textContent = '0/500'; }
      catch (er) { toast(friendlyError(er), 'error'); }
    }, 'Enviando…');
  });
}
