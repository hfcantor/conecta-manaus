// Pessoas online em tempo real (Realtime Presence do Supabase).
// Anônimo: cada aba usa um código aleatório; nada é gravado no banco e nenhum dado pessoal é enviado.
import { sb } from './supabase.js';

const el = () => document.getElementById('online-pill');
let channel = null, tracking = false;

function paint(n) {
  const pill = el(); if (!pill) return;
  pill.hidden = false;
  const b = pill.querySelector('b'); if (b) b.textContent = String(n);
  pill.setAttribute('aria-label', n === 1 ? '1 pessoa online agora' : `${n} pessoas online agora`);
  pill.title = pill.getAttribute('aria-label');
}

export function startPresence() {
  if (!sb || channel) return;
  try {
    const key = (crypto.randomUUID?.() ?? String(Math.random()).slice(2)) + '';
    channel = sb.channel('online:manaus', { config: { presence: { key } } });
    channel.on('presence', { event: 'sync' }, () => {
      const n = Object.keys(channel.presenceState()).length;
      paint(Math.max(n, 1));
    });
    const track = async () => { if (tracking || document.visibilityState === 'hidden') return; tracking = true; try { await channel.track({ t: Date.now() }); } catch { tracking = false; } };
    const untrack = async () => { if (!tracking) return; tracking = false; try { await channel.untrack(); } catch { /* ok */ } };
    channel.subscribe((status) => { if (status === 'SUBSCRIBED') track(); });
    // só conta quem está com o app aberto na tela
    document.addEventListener('visibilitychange', () => { document.visibilityState === 'visible' ? track() : untrack(); });
  } catch (e) { console.warn('presença indisponível', e); }
}
