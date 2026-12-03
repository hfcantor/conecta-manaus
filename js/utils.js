// Funções puras e utilitárias (sem dependência do navegador, exceto compressImage).

// Bairros oficiais de Manaus por zona (63 bairros reconhecidos pela Prefeitura desde a Lei 1.401/2010,
// + Colônia Japonesa, criado pela Lei 3.594/2025). Manter igual à função public.community_list() do banco.
export const CITY = 'Manaus';
export const ZONES = {
  'Centro-Sul': ['Adrianópolis', 'Aleixo', 'Chapada', 'Flores', 'Nossa Senhora das Graças', 'Parque 10 de Novembro', 'São Geraldo'],
  'Centro-Oeste': ['Alvorada', 'Bairro da Paz', 'Dom Pedro', 'Planalto', 'Redenção'],
  Norte: ['Cidade de Deus', 'Cidade Nova', 'Colônia Japonesa', 'Colônia Santo Antônio', 'Colônia Terra Nova', 'Lago Azul', 'Monte das Oliveiras', 'Nova Cidade', 'Novo Aleixo', 'Novo Israel', 'Santa Etelvina'],
  Sul: ['Betânia', 'Cachoeirinha', 'Centro', 'Colônia Oliveira Machado', 'Crespo', 'Distrito Industrial I', 'Educandos', 'Japiim', 'Morro da Liberdade', 'Nossa Senhora Aparecida', 'Petrópolis', 'Praça 14 de Janeiro', 'Presidente Vargas', 'Raiz', 'Santa Luzia', 'São Francisco', 'São Lázaro', 'Vila Buriti'],
  Leste: ['Armando Mendes', 'Colônia Antônio Aleixo', 'Coroado', 'Distrito Industrial II', 'Gilberto Mestrinho', 'Jorge Teixeira', 'Mauazinho', 'Puraquequara', 'São José Operário', 'Tancredo Neves', 'Zumbi dos Palmares'],
  Oeste: ['Compensa', 'Glória', 'Lírio do Vale', 'Nova Esperança', 'Ponta Negra', 'Santo Agostinho', 'Santo Antônio', 'São Jorge', 'São Raimundo', 'Tarumã', 'Tarumã-Açu', 'Vila da Prata'],
};
export const COMMUNITIES = Object.values(ZONES).flat().sort((a, b) => a.localeCompare(b, 'pt-BR'));
export const zoneOf = (b) => Object.keys(ZONES).find((z) => ZONES[z].includes(b)) ?? null;
// "Atende: toda Manaus" / "Zona Norte (toda), Centro, Flores…"
export function servesLabel(list, max = 4) {
  const set = new Set(list ?? []);
  if (COMMUNITIES.every((c) => set.has(c))) return `toda ${CITY}`;
  const parts = [];
  for (const [z, bs] of Object.entries(ZONES)) {
    if (bs.every((b) => set.has(b))) { parts.push(`Zona ${z}`); bs.forEach((b) => set.delete(b)); }
  }
  parts.push(...[...set].sort((a, b) => a.localeCompare(b, 'pt-BR')));
  return parts.length > max ? `${parts.slice(0, max).join(', ')} e mais ${parts.length - max}` : parts.join(', ');
}

// ------------------------------------------------------------------
// WhatsApp
// ------------------------------------------------------------------
const VALID_DDD = new Set((
  '11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 ' +
  '51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 ' +
  '91 92 93 94 95 96 97 98 99').split(' '));

/**
 * Valida e normaliza um número de WhatsApp brasileiro.
 * Aceita "(93) 99999-9999", "93 999999999", "+55 93 99999-9999" etc.
 * @returns {{ok:boolean, digits?:string, error?:string}} digits = "55" + DDD + 9 dígitos
 */
export function normalizeWhatsapp(input) {
  let d = String(input ?? '').replace(/\D/g, '');
  if (!d) return { ok: false, error: 'Digite o número do WhatsApp com DDD.' };
  d = d.replace(/^0+/, '');
  // 13 dígitos começando com 55 = já tem o código do Brasil (DDD 55 + 11 dígitos tem 13 também,
  // mas nesse caso o número nacional teria 11 dígitos: "55" + 9 dígitos = 11)
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  else if (d.length === 12 && d.startsWith('55')) {
    return { ok: false, error: 'Faltou o 9 na frente do número do celular.' };
  }
  if (d.length < 10) return { ok: false, error: 'Número incompleto. Digite o DDD e o número (ex.: 92 99999-9999).' };
  if (d.length > 11) return { ok: false, error: 'Número com dígitos demais. Confira o DDD e o número.' };
  const ddd = d.slice(0, 2);
  if (!VALID_DDD.has(ddd)) return { ok: false, error: `DDD ${ddd} não existe. Confira o DDD.` };
  if (d.length === 10) return { ok: false, error: 'Faltou o 9 na frente do número do celular.' };
  if (d[2] !== '9') return { ok: false, error: 'Celular com WhatsApp começa com 9 depois do DDD.' };
  return { ok: true, digits: '55' + d };
}

/** Máscara enquanto digita: (93) 99999-9999 */
export function maskPhone(value) {
  let d = String(value ?? '').replace(/\D/g, '');
  if (d.startsWith('55') && d.length > 11) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** 5593999999999 -> (93) 99999-9999 */
export function formatWhatsapp(digits) {
  const d = String(digits ?? '').replace(/\D/g, '');
  const n = d.length === 13 && d.startsWith('55') ? d.slice(2) : d;
  return maskPhone(n);
}

/** Link individual: https://wa.me/5593999999999?text=... */
export function whatsappLink(digits, text) {
  const d = String(digits ?? '').replace(/\D/g, '');
  if (!/^55[1-9]\d9\d{8}$/.test(d)) return null;
  const base = `https://wa.me/${d}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

// ------------------------------------------------------------------
// Pesquisa em linguagem natural: "Preciso de um pedreiro" -> ["pedreiro"]
// ------------------------------------------------------------------
export function stripAccents(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const STOPWORDS = new Set((
  'preciso precisa precisamos procuro procurando procurar quero queria queremos busco buscando buscar ' +
  'de do da dos das um uma uns umas o a os as para pra pro por favor que fazer faca encontrar achar ' +
  'contratar me estou esta com em no na nos nas perto aqui meu minha algum alguma alguem profissional ' +
  'profissionais servico servicos e ou ao la tem ter existe tenho necessito urgente hoje amanha ' +
  'onde ha tenha seja ser ir vai vou quem qual quais quanto preco valor'
).split(' '));

// Sinônimos e erros comuns de escrita -> termo cadastrado
const SYNONYMS = {
  cabelereiro: 'cabeleireiro', cabeleireira: 'cabeleireiro', cabelereira: 'cabeleireiro', cabelo: 'cabeleireiro',
  eletrecista: 'eletricista', eletricista: 'eletricista', luz: 'eletricista',
  encanadora: 'encanador', bombeiro: 'encanador', cano: 'encanador', vazamento: 'encanador',
  motoboy: 'mototaxista', moto: 'mototaxista', mototaxi: 'mototaxista', taxista: 'motorista',
  faxineira: 'diarista', faxineiro: 'diarista', faxina: 'diarista', empregada: 'diarista', domestica: 'diarista',
  marceneiro: 'carpinteiro', marcenaria: 'carpinteiro', carpintaria: 'carpinteiro',
  manicura: 'manicure', unha: 'manicure', unhas: 'manicure',
  pintora: 'pintor', pedreira: 'pedreiro', cozinheira: 'cozinheiro', barbearia: 'barbeiro',
  mecanica: 'mecanico', maquiadora: 'maquiador', maquiagem: 'maquiador',
  jardinagem: 'jardineiro', entrega: 'entregador', celular: 'celular',
};

/** Singulariza de forma simples (português). */
export function stem(word) {
  let w = word;
  if (w.length > 4 && w.endsWith('oes')) return w.slice(0, -3) + 'ao';
  if (w.length > 5 && /(res|zes|ses)$/.test(w) && !/(ses)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/**
 * Transforma o que a pessoa digitou em termos de busca.
 * "Preciso de um pedreiro" -> ["pedreiro"]; "motoristas de van" -> ["motorista","van"]
 */
export function parseSearchQuery(text) {
  const raw = stripAccents(String(text ?? '').toLowerCase())
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const out = [];
  for (const tok of raw) {
    if (STOPWORDS.has(tok)) continue;
    let t = SYNONYMS[tok] ?? SYNONYMS[stem(tok)] ?? stem(tok);
    t = SYNONYMS[t] ?? t;
    if (t.length < 2) continue;
    if (!out.includes(t)) out.push(t);
  }
  return out.slice(0, 6);
}

/**
 * Se a frase cita uma comunidade ("barbeiro no Centro"), devolve a comunidade e a frase sem ela.
 */
const BAIRRO_RES = COMMUNITIES.map((name) => [name, stripAccents(name.toLowerCase()).replace(/[^a-z0-9]+/g, '[\\s-]*')])
  .sort((a, b) => b[1].length - a[1].length)   // nomes mais longos primeiro ("Cidade Nova" antes de "Nova Cidade"…)
  .map(([name, pat]) => [name, new RegExp(`\\b(?:no|na|em|do|da|bairro|perto do|perto da)\\s+(?:bairro\\s+)?${pat}\\b`)]);
export function extractCommunity(text) {
  const t = ' ' + stripAccents(String(text ?? '').toLowerCase()) + ' ';
  // só entende como bairro quando vem depois de "no/na/em/do/da/bairro" ("vendedor de flores" não vira o bairro Flores)
  for (const [name, re] of BAIRRO_RES) {
    if (re.test(t)) return { community: name, rest: t.replace(re, ' ').replace(/\s+/g, ' ').trim() };
  }
  return { community: null, rest: String(text ?? '').trim() };
}

// ------------------------------------------------------------------
// Texto / formatação
// ------------------------------------------------------------------
export function slugify(s) {
  return stripAccents(String(s ?? '').toLowerCase()).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export function initials(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const a = parts[0][0] ?? '';
  const b = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (a + b).toUpperCase();
}

export function truncate(s, n) {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

export function firstName(name) {
  return String(name ?? '').trim().split(/\s+/)[0] ?? '';
}

export function timeAgo(dateStr, now = Date.now()) {
  const t = new Date(dateStr).getTime();
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 60) return 'agora mesmo';
  const m = Math.floor(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'ontem';
  if (d < 30) return `há ${d} dias`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return mo === 1 ? 'há 1 mês' : `há ${mo} meses`;
  return 'há mais de 1 ano';
}

export function validateFullName(name) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (n.length < 3) return 'Digite seu nome completo.';
  if (n.split(' ').length < 2) return 'Digite nome e sobrenome.';
  if (n.length > 120) return 'Nome muito longo.';
  if (/\d/.test(n)) return 'O nome não pode ter números.';
  return null;
}

export function validateEmail(email) {
  const e = String(email ?? '').trim();
  if (!e) return 'Digite seu e-mail.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return 'E-mail inválido. Exemplo: nome@gmail.com';
  return null;
}

export function validatePassword(p) {
  if (!p) return 'Crie uma senha.';
  if (p.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/^(\d)\1+$/.test(p) || /^(12345678|123456789|87654321|password|qwerty12)/i.test(p)) return 'Senha muito fácil. Misture letras e números.';
  return null;
}

/** Traduz erros do Supabase/rede para mensagens simples. */
export function friendlyError(err) {
  const msg = String(err?.message ?? err ?? '');
  const code = err?.code;
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(msg)) return 'Sem conexão com a internet. Confira seu sinal e tente de novo.';
  if (/token has expired|otp_expired|invalid.*(otp|token)|otp.*invalid|code.*(invalid|expired)/i.test(msg) || code === 'otp_expired') return 'Código errado ou vencido. Confira os 6 números ou peça um código novo.';
  if (/captcha/i.test(msg)) return 'Não foi possível confirmar que você é uma pessoa. Confira sua internet e tente de novo.';
  if (/invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/user already registered|already been registered/i.test(msg)) return 'Este e-mail já tem cadastro. Toque em "Entrar".';
  if (/email not confirmed/i.test(msg)) return 'Confirme seu e-mail: abra a mensagem que enviamos e toque no link.';
  if (/password should be at least/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/rate limit|too many requests|over_email_send_rate_limit/i.test(msg) || err?.status === 429) return 'Muitas tentativas agora. Espere alguns minutos e tente de novo.';
  if (/email address .* is invalid|email_address_invalid|unable to validate email/i.test(msg) || code === 'email_address_invalid') return 'Esse e-mail não é válido. Confira e tente de novo.';
  if (/signup.*disabled|signups not allowed/i.test(msg)) return 'Novos cadastros estão desativados no momento.';
  if (code === 'P0001' && msg && msg.length < 160) return msg;   // mensagens das regras do banco (já em português)
  if (code === '23505' && /reviews_worker_id_author_id/i.test(msg)) return 'Você já avaliou este profissional. Você pode editar a sua avaliação.';
  if (code === '23505' || /duplicate key/i.test(msg)) return 'Você já tem um cadastro. Abra "Minha conta" para editar.';
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) return 'Você não tem permissão para fazer isso.';
  if (/limite de 12 fotos/i.test(msg)) return 'Limite de 12 fotos por profissional.';
  if (/jwt expired|not authenticated|invalid jwt/i.test(msg)) return 'Sua sessão expirou. Entre novamente.';
  if (/payload too large|exceeded the maximum allowed size/i.test(msg)) return 'A imagem é grande demais.';
  return 'Algo deu errado. Tente novamente em instantes.';
}

// ------------------------------------------------------------------
// Imagens: reduz fotos de celular (3–10 MB) para ~150–400 KB antes de enviar
// ------------------------------------------------------------------
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export async function compressImage(file, { maxSize = 1400, quality = 0.82 } = {}) {
  if (!file || !/^image\//.test(file.type || '')) throw new Error('Escolha um arquivo de imagem (foto).');
  if (file.size > 25 * 1024 * 1024) throw new Error('A foto é grande demais (máximo 25 MB).');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível abrir essa foto. Tente outra.')); };
      img.src = url;
    });
  }
  const w0 = bitmap.width, h0 = bitmap.height;
  const scale = Math.min(1, maxSize / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  if (bitmap.close) bitmap.close();
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('Não foi possível preparar a foto.');
  return blob;
}

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// ---------------------------------------------------------------------
// Vídeos curtos por link (YouTube Shorts, Reels, TikTok, Facebook)
// O vídeo não é guardado no app: só o tipo e o código, e toca o player oficial.
// ---------------------------------------------------------------------
export const VIDEO_PROVIDERS = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook' };

/** Lê um link e devolve { provider, ref } — ou null se não for um vídeo aceito. */
export function parseVideoLink(input) {
  let raw = String(input ?? '').trim();
  if (!raw || /\s/.test(raw)) return null;
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  let u; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|web\.|mobile\.|music\.)/, '');
  const path = u.pathname;
  let m;
  if (host === 'youtu.be') {
    m = path.match(/^\/([A-Za-z0-9_-]{11})\/?$/);
    return m ? { provider: 'youtube', ref: m[1] } : null;
  }
  if (host === 'youtube.com') {
    m = path.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})(?:[/?]|$)/);
    if (m) return { provider: 'youtube', ref: m[1] };
    const v = u.searchParams.get('v');
    if (path === '/watch' && v && /^[A-Za-z0-9_-]{11}$/.test(v)) return { provider: 'youtube', ref: v };
    return null;
  }
  if (host === 'tiktok.com') {
    m = path.match(/\/video\/(\d{8,25})(?:[/?]|$)/);
    return m ? { provider: 'tiktok', ref: m[1] } : null;
  }
  if (host === 'instagram.com') {
    m = path.match(/^\/(?:[A-Za-z0-9_.]+\/)?(?:reels?|p|tv)\/([A-Za-z0-9_-]{5,20})(?:[/?]|$)/);
    return m ? { provider: 'instagram', ref: m[1] } : null;
  }
  if (host === 'facebook.com') {
    m = path.match(/^\/reel\/(\d{6,25})(?:[/?]|$)/);
    if (m) return { provider: 'facebook', ref: `https://www.facebook.com/reel/${m[1]}` };
    m = path.match(/^\/(?:[A-Za-z0-9_.-]+\/)?videos\/(?:[A-Za-z0-9_.-]+\/)?(\d{6,25})(?:[/?]|$)/);
    if (m) return { provider: 'facebook', ref: `https://www.facebook.com/watch/?v=${m[1]}` };
    const v = u.searchParams.get('v');
    if (/^\/watch\/?$/.test(path) && v && /^\d{6,25}$/.test(v)) return { provider: 'facebook', ref: `https://www.facebook.com/watch/?v=${v}` };
    return null;
  }
  return null;
}

/** Mensagem de ajuda quando o link não é aceito. */
export function videoLinkHelp(input) {
  const s = String(input ?? '').toLowerCase();
  if (/vm\.tiktok|vt\.tiktok|fb\.watch|\/share\/|instagr\.am|youtube\.com\/@|\/channel\//.test(s))
    return 'Esse é um link curto ou de perfil. Abra o vídeo no navegador e copie o endereço completo da barra.';
  return 'Não reconheci esse link. Use o link de um vídeo do YouTube (Shorts), Instagram (Reels), TikTok ou Facebook.';
}

/** Endereço do player oficial para embutir. */
export function videoEmbedUrl(provider, ref, { autoplay = false } = {}) {
  if (provider === 'youtube') return `https://www.youtube-nocookie.com/embed/${ref}?playsinline=1&rel=0&modestbranding=1${autoplay ? '&autoplay=1&mute=1' : ''}`;
  if (provider === 'tiktok') return `https://www.tiktok.com/embed/v2/${ref}`;
  if (provider === 'instagram') return `https://www.instagram.com/reel/${ref}/embed/`;
  if (provider === 'facebook') return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(ref)}&show_text=false&width=360`;
  return '';
}

/** Endereço para abrir o vídeo na própria plataforma. */
export function videoWatchUrl(provider, ref) {
  if (provider === 'youtube') return `https://www.youtube.com/shorts/${ref}`;
  if (provider === 'tiktok') return `https://www.tiktok.com/@_/video/${ref}`;
  if (provider === 'instagram') return `https://www.instagram.com/reel/${ref}/`;
  if (provider === 'facebook') return ref;
  return '#';
}
