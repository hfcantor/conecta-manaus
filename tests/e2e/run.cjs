/* Testes de interface (Playwright + mock do Supabase).
   Uso:  node tests/e2e/run.cjs            (precisa do pacote "playwright" instalado)
   Gera capturas de tela em tests/e2e/screenshots/ */
const http = require('http');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const ROOT = path.resolve(__dirname, '../..');
const SHOTS = path.join(__dirname, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const MOCK_JS = fs.readFileSync(path.join(__dirname, 'mock-supabase.js'), 'utf8');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/admin' || p === '/admin/') p = '/admin/index.html';
  // app administrativo: arquivos próprios em /admin; js, css e fontes compartilhados vêm da raiz (como no build)
  if (p.startsWith('/admin/') && !fs.existsSync(path.join(ROOT, p))) p = p.slice('/admin'.length);
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role, iss: 'supabase' })}.sig`;

let passed = 0, failed = 0;
const failures = [];
function ok(cond, label) {
  if (cond) { passed++; console.log('  ✔', label); } else { failed++; failures.push(label); console.log('  ✘ FALHOU:', label); }
}
const step = (t) => console.log('\n▶', t);

async function newPage(browser, base, { mock = {}, config = 'ok', viewport = { width: 390, height: 844 }, ctxOpts = {} } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: 'pt-BR', hasTouch: viewport.width < 600, ...ctxOpts });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const key = config === 'secret' ? jwt('service_role') : jwt('anon');
  await page.route('**/js/vendor/supabase.js', (r) => r.fulfill({ contentType: 'text/javascript', body: MOCK_JS }));
  if (config === 'none') {
    await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "window.PLANALTO_CONFIG={SUPABASE_URL:'COLE_AQUI_A_URL_DO_PROJETO',SUPABASE_ANON_KEY:'COLE_AQUI_A_ANON_KEY'};" }));
  } else {
    await page.route('**/js/config.js', (r) => r.fulfill({
      contentType: 'text/javascript',
      body: `window.__MOCK=${JSON.stringify(mock)};window.PLANALTO_CONFIG={SUPABASE_URL:'https://testproj.supabase.co',SUPABASE_ANON_KEY:'${key}',WHATSAPP_MESSAGE:'Olá, {nome}! Vi seu perfil no Planalto Conecta.'};`,
    }));
  }
  page.errors = errors;
  return { page, context };
}

async function pngBuffer(page, w = 640, h = 480, color = '#2a8') {
  const data = await page.evaluate(({ w, h, color }) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = '40px sans-serif'; x.fillText('foto', 20, 60);
    return c.toDataURL('image/png').split(',')[1];
  }, { w, h, color });
  return Buffer.from(data, 'base64');
}

async function snap(page, name, full = false) {
  await page.waitForTimeout(900); // espera as animações de entrada terminarem
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const text = (page, sel) => page.locator(sel).first().innerText();

async function signupAndRegister(page, base, { email, name, whatsapp, community = 'Centro', cat = 'Construção', prof = 'Pedreiro', custom = null, desc = 'Faço reformas, muros e acabamentos com muito capricho.', serves = ['Centro', 'Japiim'], services = ['Reboco', 'Piso'], photos = 1 }) {
  await page.goto(base + '/#/cadastrar');
  await page.waitForSelector('[data-auth]');
  await page.click('[data-mode=signup]');
  await page.waitForSelector('[data-terms]'); await page.waitForTimeout(300);
  await page.fill('#email', email); await page.fill('#password', 'senha123'); await page.check('[data-terms]');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-form]');
  await page.setInputFiles('[data-avatar]', { name: 'rosto.png', mimeType: 'image/png', buffer: await pngBuffer(page, 800, 800, '#36c') });
  await page.waitForFunction(() => document.querySelector('[data-avatar-preview] img'));
  await page.fill('#f-name', name);
  await page.selectOption('#f-com', community);
  await page.selectOption('#f-cat', { label: cat });
  if (custom) { await page.selectOption('#f-prof', { label: 'Outra profissão (não está na lista)' }); await page.fill('#f-custom', custom); }
  else await page.selectOption('#f-prof', { label: prof });
  await page.evaluate((serves) => { document.querySelectorAll('input[name=serves]').forEach((el) => { el.checked = serves.includes(el.value); }); document.querySelector('[data-form]').dispatchEvent(new Event('change', { bubbles: true })); }, serves);
  await page.fill('#f-desc', desc);
  for (const s of services) { await page.fill('#f-serv', s); await page.press('#f-serv', 'Enter'); }
  await page.fill('#f-wa', whatsapp);
  if (photos) {
    const files = [];
    for (let i = 0; i < photos; i++) files.push({ name: `t${i}.png`, mimeType: 'image/png', buffer: await pngBuffer(page, 1600, 1200, ['#c63', '#639', '#396'][i % 3]) });
    await page.setInputFiles('[data-add-photos]', files);
    await page.waitForFunction((n) => document.querySelectorAll('[data-rm-new]').length === n, photos);
  }
  await page.check('input[name=consent]', { force: true });
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const allErrors = [];

  // ------------------------------------------------------------------
  step('1. Configuração pendente e chave secreta');
  {
    const { page, context } = await newPage(browser, base, { config: 'none' });
    await page.goto(base + '/');
    await page.waitForSelector('.setup');
    ok((await text(page, '.setup h1')).includes('configurar'), 'sem config.js válido mostra tela de configuração');
    await context.close();
    const s = await newPage(browser, base, { config: 'secret' });
    await s.page.goto(base + '/');
    await s.page.waitForSelector('.setup');
    ok((await text(s.page, '.setup h1')).includes('Chave secreta'), 'service_role no config.js é recusada');
    await s.context.close();
  }

  // ------------------------------------------------------------------
  step('2. Página inicial (banco vazio, sem dados fictícios)');
  const { page, context } = await newPage(browser, base);
  await page.goto(base + '/');
  await page.waitForSelector('.prof-tile');
  ok((await text(page, '.hero h1')) === 'Encontre profissionais perto de você!', 'frase principal');
  ok((await page.locator('.hero .slogan').innerText()).includes('Quem precisa encontra. Quem trabalha aparece.'), 'slogan');
  ok((await page.getAttribute('.searchbar input', 'placeholder')) === 'Qual serviço você está procurando?', 'placeholder da busca');
  ok((await page.locator('.cat-group').count()) === 5, '5 categorias');
  ok((await page.locator('.prof-tile').count()) === 29 + 5, '29 profissões + 5 "Outros de…"');
  for (const n of ['Pedreiro', 'Ajudante de pedreiro', 'Azulejista', 'Mototaxista', 'Frete e mudanças', 'Maquiador', 'Distribuidoras', 'Técnico de celular', 'Cozinheiro']) {
    ok((await page.locator('.prof-tile', { hasText: n }).count()) >= 1, `profissão "${n}" presente`);
  }
  ok((await page.locator('[data-seg] option').count()) === 65 && (await page.locator('[data-seg] optgroup').count()) === 6 && (await page.locator('[data-seg] option').first().innerText()) === 'Toda Manaus', 'seletor de bairro: toda Manaus + 64 bairros em 6 zonas');
  ok(await page.locator('[data-cta-register]').isVisible(), 'botão cadastrar meu serviço');
  ok((await page.locator('#h-recent').count()) === 1, 'seção "Cadastrados recentemente"');
  ok((await page.locator('[data-recent] .empty').innerText()).includes('Ainda não há profissionais'), 'estado vazio honesto (sem cadastros inventados)');
  ok((await page.locator('.site-footer').innerText()).includes('Conectando trabalhadores e oportunidades.'), 'rodapé: frase');
  ok((await page.locator('.site-footer').innerText()).replace(/\s+/g, ' ').includes('todos os bairros de Manaus'), 'rodapé: bairros de Manaus');
  ok(await noOverflow(page), 'sem rolagem horizontal (390px)');
  await snap(page, '01-home-mobile.png');
  await snap(page, '01-home-mobile-full.png', true);

  // ------------------------------------------------------------------
  step('3. Cadastro do trabalhador: validações');
  await page.goto(base + '/#/cadastrar');
  await page.waitForSelector('[data-auth]');
  ok((await text(page, 'h1')).includes('CADASTRE SEU SERVIÇO'), 'título "CADASTRE SEU SERVIÇO"');
  await page.click('[data-mode=signup]');
  await page.click('button[type=submit]');
  ok((await page.locator('[data-err=email]').innerText()).includes('Digite seu e-mail'), 'e-mail obrigatório');
  await page.fill('#email', 'joao@teste.com'); await page.fill('#password', '123');
  await page.click('button[type=submit]');
  ok((await page.locator('[data-err=password]').innerText()).includes('pelo menos 8'), 'senha curta rejeitada');
  await page.fill('#password', 'senha123');
  await page.click('button[type=submit]');
  ok((await page.locator('[data-err=terms]').innerText()).includes('Termos de Uso'), 'criar conta exige aceitar os Termos de Uso');
  ok((await page.locator('.check-row a[href="termos.html"]').count()) === 1, 'link para os Termos de Uso no cadastro');
  await page.check('[data-terms]');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-form]');
  ok(true, 'conta criada e formulário aberto');
  await page.waitForFunction(() => window.__mockDb().terms_acceptance.length === 1, null, { timeout: 5000 }).catch(() => {});
  ok(await page.evaluate(() => window.__mockDb().terms_acceptance.length === 1), 'aceite dos Termos gravado no banco');
  await page.click('[data-submit]');
  const errs = await page.locator('[data-form] .field-error:not([hidden])').allInnerTexts();
  ok(errs.length >= 7, `formulário vazio mostra ${errs.length} erros`);
  ok(errs.some((e) => e.includes('foto')) && errs.some((e) => e.includes('nome')) && errs.some((e) => e.includes('WhatsApp')), 'erros de foto/nome/WhatsApp');
  await snap(page, '02-cadastro-erros.png', true);
  await page.fill('#f-wa', '93 9999'); await page.press('#f-wa', 'Tab');
  ok((await page.locator('[data-err=whatsapp]').innerText()).includes('incompleto'), 'WhatsApp incompleto');
  await page.fill('#f-wa', '9399999999'); await page.press('#f-wa', 'Tab');
  ok((await page.locator('[data-err=whatsapp]').innerText()).includes('9 na frente'), 'WhatsApp sem o 9');
  await page.fill('#f-wa', '(00) 99999-9999'); await page.press('#f-wa', 'Tab');
  ok((await page.locator('[data-err=whatsapp]').innerText()).includes('DDD'), 'DDD inválido');
  await page.fill('#f-wa', '93999999999');
  ok((await page.inputValue('#f-wa')) === '(93) 99999-9999', 'máscara automática do telefone');
  await page.fill('#f-name', 'João'); await page.click('[data-submit]');
  ok((await page.locator('[data-err=full_name]').innerText()).includes('sobrenome'), 'exige nome e sobrenome');
  await snap(page, '03-cadastro-form.png', true);
  await page.evaluate(() => { document.querySelector('[data-form]').reset(); });
  await page.click('#install-btn', { trial: true, timeout: 500 }).catch(() => {});
  // sai e refaz o fluxo completo com outra conta no passo 4
  await page.evaluate(async () => { localStorage.removeItem('mocksession'); });

  // ------------------------------------------------------------------
  step('4. Cadastro completo do trabalhador 1 (Pedreiro) — com tentativa de XSS no nome');
  await page.goto(base + '/#/');
  await page.reload();
  await page.waitForSelector('.prof-tile');
  await signupAndRegister(page, base, { email: 'joao2@teste.com', name: '<img src=x onerror=window.__xss=true> Silva', whatsapp: '(93) 99111-2222', desc: 'Faço reformas <script>window.__xss2=1</script><img src=x onerror=window.__xss3=1> com capricho.' });
  await snap(page, '04-cadastro-preenchido.png', true);
  await page.click('[data-submit]');
  await page.waitForSelector('.success-hero h1');
  ok((await text(page, '.success-hero h1')).includes('Cadastro enviado'), 'tela de sucesso após concluir');
  const db1 = await page.evaluate(() => window.__mockDb());
  const w1 = db1.workers[0];
  ok(db1.workers.length === 1 && w1.status === 'pending', 'cadastro novo fica "pending" (aguardando aprovação)');
  ok(w1.whatsapp === '5593991112222', 'WhatsApp salvo normalizado: ' + w1.whatsapp);
  ok(w1.serves_communities.join() === 'Centro,Japiim' && w1.services.join() === 'Reboco,Piso', 'comunidades e serviços salvos');
  ok(db1.worker_photos.length === 1 && !!w1.photo_path && Object.keys(db1.files).length === 2, 'foto de perfil + 1 foto de trabalho enviadas');
  ok((await page.evaluate(() => [window.__xss, window.__xss2, window.__xss3])).every((v) => v === undefined), 'XSS no nome/descrição NÃO executou');
  const fileSize = await page.evaluate(() => Object.values(window.__mockDb().files).map((d) => d.length));
  ok(fileSize.every((n) => n < 300000), 'fotos comprimidas antes do envio (' + fileSize.map((n) => Math.round(n / 1024) + 'KB').join(', ') + ')');
  await snap(page, '05-cadastro-sucesso.png');
  await page.click('a[href="#/minha-conta"].btn');
  await page.waitForSelector('.status-card');
  ok((await text(page, '.status-card')).includes('Aguardando aprovação'), 'Minha conta mostra "Aguardando aprovação"');
  await snap(page, '06-minha-conta-pendente.png');

  // ------------------------------------------------------------------
  step('5. Visitante não vê perfil pendente');
  await page.click('[data-logout]');
  await page.waitForSelector('.hero');
  await page.goto(base + '/#/buscar?q=pedreiro');
  await page.waitForSelector('.empty');
  ok((await text(page, '.empty')).includes('Nenhum profissional'), 'pendente não aparece na pesquisa pública');
  await page.goto(base + `/#/profissional/${w1.id}`);
  await page.waitForSelector('.empty');
  ok((await text(page, '.empty')).includes('Perfil não encontrado'), 'perfil pendente não abre para o público');

  // ------------------------------------------------------------------
  step('6. Painel administrativo: login protegido, aprovação, destaque');
  await page.goto(base + '/#/admin');
  await page.waitForSelector('.empty');
  ok((await text(page, '.empty')).includes('app separado'), 'site público: #/admin manda para o app administrativo');
  await page.goto(base + '/admin/#/admin');
  await page.waitForSelector('[data-auth]');
  ok((await page.locator('#bell-link').isHidden()) && (await page.locator('.admin-tabbar').isHidden()), 'app admin: menus escondidos antes do login');
  ok((await page.locator('[data-mode]').count()) === 0, 'admin: sem opção de criar conta');
  await page.fill('#email', 'joao2@teste.com'); await page.fill('#password', 'senha123');
  await page.click('button[type=submit]');
  await page.waitForSelector('.empty');
  ok((await text(page, '.empty')).includes('Acesso restrito'), 'conta comum NÃO acessa o painel');
  await page.click('[data-logout]');
  await page.waitForSelector('[data-auth]');
  await page.fill('#email', 'admin@planalto.test'); await page.fill('#password', 'errada');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-err=form]:not([hidden])');
  ok((await page.locator('[data-err=form]').innerText()).includes('incorretos'), 'senha errada: mensagem clara');
  await page.fill('#password', 'admin123'); await page.click('button[type=submit]');
  await page.waitForSelector('.admin-tabs');
  await page.waitForSelector('.kpi');
  ok((await page.locator('.kpi', { hasText: 'Cadastros no total' }).innerText()).includes('1'), 'resumo: 1 cadastro');
  ok((await page.locator('.alert.warn').innerText()).includes('aguardando aprovação'), 'alerta de pendência');
  await snap(page, '07-admin-resumo.png', true);
  await page.click('[data-tab=profissionais]');
  await page.waitForSelector('.admin-item');
  ok((await text(page, '.admin-item')).includes('Aguardando aprovação'), 'lista de pendentes');
  await snap(page, '08-admin-profissionais.png', true);
  // rejeitar com motivo
  await page.click('[data-act=reject]');
  await page.fill('.modal textarea', 'Foto não mostra o rosto');
  await page.click('.modal [data-act=yes]');
  await page.waitForSelector('.empty');
  ok((await page.evaluate(() => window.__mockDb().workers[0].status)) === 'rejected', 'admin rejeita com motivo');
  await page.selectOption('#a-st', 'rejected');
  await page.waitForSelector('.admin-item');
  ok((await text(page, '.admin-item')).includes('Foto não mostra o rosto'), 'motivo da rejeição aparece');
  await page.click('[data-act=approve]');
  await page.waitForSelector('.empty');
  ok((await page.evaluate(() => window.__mockDb().workers[0].status)) === 'approved', 'admin aprova');
  await page.selectOption('#a-st', 'approved');
  await page.waitForSelector('[data-act=feature]');
  await page.click('[data-act=feature]');
  await page.waitForFunction(() => window.__mockDb().workers[0].featured === true);
  ok(true, 'admin destaca profissional');
  // editar pelo admin
  await page.click('a:has-text("Editar")');
  await page.waitForSelector('[data-form]');
  ok((await page.inputValue('#f-wa')) === '(93) 99111-2222', 'admin edita: formulário carregado com dados');
  await page.fill('#f-desc', 'Descrição ajustada pelo administrador para ficar melhor.');
  await page.click('[data-submit]');
  await page.waitForSelector('.admin-tabs');
  ok((await page.evaluate(() => window.__mockDb().workers[0].description)).includes('ajustada pelo administrador'), 'admin edita cadastro');
  ok((await page.evaluate(() => window.__mockDb().workers[0].status)) === 'approved', 'edição do admin mantém aprovado');

  // categorias
  await page.click('[data-tab=categorias]');
  await page.waitForSelector('[data-new-cat]');
  await page.fill('[data-new-cat] input[name=name]', 'Saúde');
  await page.click('[data-new-cat] button[type=submit]');
  await page.waitForSelector('[data-cat] :text("Saúde")');
  ok((await page.evaluate(() => window.__mockDb().categories.some((c) => c.slug === 'saude'))), 'admin cria categoria');
  await snap(page, '09-admin-categorias.png', true);
  const catBox = page.locator('[data-cat]', { hasText: 'Saúde' }).first();
  await catBox.locator('[data-new-prof] input[name=name]').fill('Fisioterapeuta');
  await catBox.locator('[data-new-prof] button[type=submit]').click();
  await page.waitForSelector('.prof-item:has-text("Fisioterapeuta")');
  ok(true, 'admin cria profissão dentro da categoria');
  await page.click('[data-tab=denuncias]');
  await page.waitForSelector('.empty');
  ok((await text(page, '.empty')).includes('Nenhuma denúncia'), 'denúncias: vazio');
  await page.click('[data-logout], a[href="#/minha-conta"] >> nth=0').catch(() => {});

  // ------------------------------------------------------------------
  step('7. Visitante (sem login): destaque, pesquisa, filtros, perfil e WhatsApp individual');
  await page.evaluate(() => localStorage.removeItem('mocksession'));
  await page.goto(base + '/'); await page.reload();
  await page.waitForSelector('.worker-card');
  ok((await page.locator('#h-feat').count()) === 1, 'seção "Profissionais em destaque"');
  ok((await page.locator('.worker-card').count()) === 2, 'aparece em destaque e em recentes');
  const card = page.locator('.worker-card').first();
  ok((await card.innerText()).includes('Pedreiro'), 'card mostra a profissão');
  ok((await page.locator('.worker-card img').first().getAttribute('src')).startsWith('data:image'), 'card mostra a foto enviada');
  await snap(page, '10-home-com-profissional.png', true);

  // pesquisa em linguagem natural
  await page.fill('.hero input[name=q]', 'Preciso de um pedreiro');
  await page.press('.hero input[name=q]', 'Enter');
  await page.waitForSelector('#s-q');
  await page.waitForSelector('.worker-card');
  ok(page.url().includes('#/buscar?q=Preciso'), 'busca leva à página de resultados');
  ok((await page.locator('.worker-card').count()) === 1, '"Preciso de um pedreiro" encontra o pedreiro');
  await page.fill('#s-q', 'Preciso de um eletricista'); await page.press('#s-q', 'Enter');
  await page.waitForSelector('.empty');
  ok((await text(page, '.empty')).includes('Nenhum profissional'), '"eletricista" sem resultado → mensagem amigável');
  await page.fill('#s-q', 'PEDREIROS'); await page.press('#s-q', 'Enter');
  await page.waitForSelector('.worker-card');
  ok(true, 'plural/maiúsculas/acentos funcionam');
  await page.fill('#s-q', 'pedreiro no Japiim'); await page.press('#s-q', 'Enter');
  await page.waitForSelector('.worker-card');
  ok((await page.locator('.chip-x', { hasText: 'Japiim' }).count()) === 1, 'comunidade citada na frase vira filtro (atende no Japiim)');
  await page.fill('#s-q', ''); await page.press('#s-q', 'Enter');
  await page.waitForSelector('.worker-card');
  // filtros
  await page.selectOption('select[name=com]', 'Flores');
  await page.waitForSelector('.empty');
  ok(true, 'filtro bairro Flores: ele não mora nem atende lá → vazio');
  await page.selectOption('select[name=com]', 'Japiim');
  await page.waitForSelector('.worker-card');
  ok(true, 'filtro bairro Japiim: atende lá → aparece');
  await page.selectOption('select[name=cat]', { label: 'Beleza' });
  await page.waitForSelector('.empty');
  ok(true, 'filtro categoria Beleza → vazio');
  await page.selectOption('select[name=cat]', { label: 'Construção' });
  await page.waitForSelector('.worker-card');
  await page.selectOption('select[name=prof]', { label: 'Pedreiro' });
  await page.waitForSelector('.worker-card');
  ok(true, 'filtro profissão Pedreiro');
  await page.fill('input[name=serv]', 'reboco');
  await page.waitForTimeout(700);
  ok((await page.locator('.worker-card').count()) === 1, 'filtro serviço oferecido: "reboco"');
  await page.fill('input[name=serv]', 'xyz');
  await page.waitForSelector('.empty');
  await page.click('[data-clear-all]');
  await page.waitForSelector('.worker-card');
  ok(true, 'Limpar filtros restaura a lista');
  await snap(page, '11-busca.png', true);
  // atalho vindo da home: categoria
  await page.goto(base + '/'); await page.waitForSelector('.prof-tile');
  await page.click('.prof-tile:has-text("Pedreiro") >> nth=0');
  await page.waitForSelector('.worker-card');
  ok(page.url().includes('prof=Pedreiro'), 'tocar em "Pedreiro" na home abre a busca filtrada');

  // perfil
  await page.click('.worker-card .btn-outline');
  await page.waitForSelector('.profile-hero');
  ok((await text(page, '.profile-hero h1')).includes('Silva'), 'perfil: nome');
  ok((await page.locator('.profile-hero').innerText()).includes('Pedreiro'), 'perfil: profissão');
  ok((await page.locator('.profile-hero').innerText()).includes('Mora em Centro'), 'perfil: comunidade');
  ok((await page.locator('#h-sobre ~ p').innerText()).includes('administrador'), 'perfil: descrição');
  ok((await page.locator('.service-list li').allInnerTexts()).join(',').includes('Reboco'), 'perfil: serviços oferecidos');
  ok((await page.locator('.gallery img').count()) === 1, 'perfil: galeria de trabalhos');
  ok((await page.evaluate(() => [window.__xss, window.__xss2, window.__xss3])).every((v) => v === undefined), 'perfil: XSS não executou');
  ok((await text(page, '.profile-hero h1')).startsWith('<img'), 'nome com HTML aparece como texto');
  const waHref = await page.locator('.wa-sticky a[data-wa]').getAttribute('href');
  ok(/^https:\/\/wa\.me\/5593991112222\?text=/.test(waHref), 'botão WhatsApp usa o número DO profissional: ' + waHref.slice(0, 40));
  ok(decodeURIComponent(waHref).includes('Olá, <img'), 'mensagem pré-escrita inclui o primeiro nome');
  ok((await page.locator('.wa-sticky a').innerText()).includes('CHAMAR NO WHATSAPP'), 'texto "CHAMAR NO WHATSAPP"');
  ok((await page.locator('.wa-sticky a').getAttribute('target')) === '_blank', 'abre em nova aba');
  await snap(page, '12-perfil-mobile.png');
  await snap(page, '12-perfil-mobile-full.png', true);
  // clique registra evento (impede abrir mesmo link externo)
  await context.route('https://wa.me/**', (r) => r.fulfill({ body: 'wa' }));
  const [popup] = await Promise.all([context.waitForEvent('page'), page.click('.wa-sticky a')]);
  ok(popup.url().startsWith('https://wa.me/5593991112222'), 'clique abre wa.me do profissional correto');
  await popup.close();
  await page.waitForTimeout(100);
  const evs = await page.evaluate(() => window.__mockDb().events.map((e) => e.type));
  ok(evs.includes('whatsapp_click') && evs.includes('profile_view') && evs.includes('search') && evs.includes('visit'), 'estatísticas registradas: ' + [...new Set(evs)].join(','));

  // galeria ampliada
  await page.click('.gallery button');
  await page.waitForSelector('.lightbox img');
  ok(true, 'foto da galeria amplia');
  await page.keyboard.press('Escape');
  ok((await page.locator('.lightbox').count()) === 0, 'Esc fecha a foto');

  // denúncia
  await page.click('[data-report]');
  await page.selectOption('#r-reason', 'numero_errado');
  await page.fill('#r-det', 'O número é de outra pessoa');
  await page.click('.modal button[type=submit]');
  await page.waitForFunction(() => window.__mockDb().reports.length === 1);
  ok((await page.evaluate(() => window.__mockDb().reports[0].reason)) === 'numero_errado', 'visitante envia denúncia (sem login)');

  // ------------------------------------------------------------------
  step('8. Segundo trabalhador: cada perfil tem SEU número; profissão personalizada');
  await page.evaluate(() => localStorage.removeItem('mocksession'));
  await signupAndRegister(page, base, { email: 'maria@teste.com', name: 'Maria Oliveira', whatsapp: '94 98888-7777', community: 'Flores', cat: 'Beleza', custom: 'Designer de sobrancelhas', serves: ['Flores'], services: ['Design', 'Henna'], desc: 'Atendo em casa, com horário marcado e material descartável.', photos: 0 });
  await page.click('[data-submit]');
  await page.waitForSelector('.success-hero');
  const w2 = (await page.evaluate(() => window.__mockDb())).workers[1];
  ok(w2.custom_profession === true && w2.profession === 'Designer de sobrancelhas' && w2.profession_id === null, 'profissão fora da lista é aceita');
  ok(w2.whatsapp === '5594988887777' && w2.whatsapp !== w1.whatsapp, 'WhatsApp diferente do primeiro: ' + w2.whatsapp);
  // admin aprova por baixo dos panos (já testado pela UI) e visitante confere
  await page.evaluate(() => { const db = window.__mockDb(); db.workers[1].status = 'approved'; db.workers[1].approved_at = new Date().toISOString(); localStorage.setItem('mockdb', JSON.stringify(db)); localStorage.removeItem('mocksession'); });
  await page.goto(base + '/'); await page.reload(); await page.waitForSelector('.worker-card');
  await page.goto(base + '/#/buscar?q=' + encodeURIComponent('sobrancelhas'));
  await page.waitForSelector('.worker-card');
  ok((await page.locator('.worker-card').count()) === 1, 'profissão personalizada é encontrada na busca');
  const hrefs = await page.locator('.worker-card a[data-wa]').evaluateAll((a) => a.map((x) => x.href.split('?')[0]));
  await page.goto(base + '/#/buscar?com='); await page.waitForSelector('.worker-card');
  const all = await page.locator('.worker-card a[data-wa]').evaluateAll((a) => a.map((x) => x.href.split('?')[0]));
  ok(all.length === 2 && new Set(all).size === 2, 'dois profissionais → dois links wa.me diferentes: ' + all.join(' , '));
  ok(all.every((h) => /^https:\/\/wa\.me\/55\d{11}$/.test(h)), 'formato https://wa.me/55DDDNÚMERO');
  // busca por frase
  for (const [q, n] of [['preciso de um barbeiro', 0], ['Preciso de uma manicure', 0], ['designer', 1], ['procuro profissional em Flores', 1]]) {
    await page.goto(base + '/#/buscar?com=&q=' + encodeURIComponent(q));
    await page.waitForSelector('.worker-card, .empty');
    ok((await page.locator('.worker-card').count()) === n, `busca "${q}" → ${n} resultado(s)`);
  }

  // ------------------------------------------------------------------
  step('9. Trabalhador edita o cadastro; troca de WhatsApp volta para análise');
  await page.evaluate(() => localStorage.removeItem('mocksession'));
  await page.goto(base + '/#/minha-conta'); await page.waitForSelector('[data-auth]');
  await page.fill('#email', 'maria@teste.com'); await page.fill('#password', 'senha123'); await page.click('button[type=submit]');
  await page.waitForSelector('.status-card');
  ok((await text(page, '.status-card')).includes('no ar'), 'minha conta: perfil no ar');
  ok((await page.locator('.stat').count()) === 2, 'minha conta: estatísticas do trabalhador');
  await page.click('a:has-text("Editar meu cadastro")');
  await page.waitForSelector('[data-form]');
  ok((await page.inputValue('#f-name')) === 'Maria Oliveira' && (await page.inputValue('#f-custom')) === 'Designer de sobrancelhas', 'edição: formulário preenchido');
  ok((await page.locator('.tag').count()) === 2, 'edição: serviços carregados');
  await page.fill('#f-wa', '94 98888-0000');
  await page.click('[data-submit]');
  await page.waitForSelector('.status-card');
  ok((await page.evaluate(() => window.__mockDb().workers[1].status)) === 'pending', 'trocar WhatsApp → volta para "pending"');
  ok((await page.evaluate(() => window.__mockDb().workers[1].whatsapp)) === '5594988880000', 'novo WhatsApp salvo');
  // excluir cadastro
  await page.click('[data-delete]');
  await page.click('.modal [data-act=yes]');
  await page.waitForSelector('a:has-text("CADASTRAR MEU SERVIÇO")');
  ok((await page.evaluate(() => window.__mockDb().workers.length)) === 1, 'trabalhador exclui o próprio cadastro');
  // exclusão da CONTA inteira (exigência da Play Store)
  await page.click('[data-delete-account]');
  await page.click('.modal [data-act=yes]');
  await page.waitForSelector('.hero', { timeout: 15000 });
  ok(!(await page.evaluate(() => window.__mockDb().users.some((u) => u.email === 'maria@teste.com'))), 'excluir conta apaga o usuário (e-mail) do sistema');
  await page.goto(base + '/#/entrar'); await page.waitForSelector('[data-auth]');
  await page.fill('#email', 'maria@teste.com'); await page.fill('#password', 'senha123'); await page.click('button[type=submit]');
  await page.waitForSelector('[data-err=form]:not([hidden])');
  ok((await page.locator('[data-err=form]').innerText()).includes('incorretos'), 'após excluir a conta não é possível entrar de novo');

  // ------------------------------------------------------------------
  step('10. Admin: denúncias e estatísticas');
  await page.goto(base + '/admin/#/admin'); await page.waitForSelector('[data-auth]');
  await page.fill('#email', 'admin@planalto.test'); await page.fill('#password', 'admin123'); await page.click('button[type=submit]');
  await page.waitForSelector('.admin-tabs');
  ok((await page.locator('[data-open-reports]').innerText()) === '1', 'bolha de denúncias abertas = 1');
  ok((await page.locator('.kpis').nth(1).innerText()).match(/\d/g).length >= 4, 'acessos nos últimos 30 dias');
  ok((await text(page, '.two-col')).includes('pedreiro'), 'busca mais feita aparece nas estatísticas');
  await snap(page, '13-admin-resumo-com-dados.png', true);
  await page.click('[data-tab=denuncias]');
  await page.waitForSelector('.admin-item');
  ok((await text(page, '.admin-item')).includes('WhatsApp errado'), 'denúncia listada com motivo');
  await snap(page, '14-admin-denuncias.png', true);
  await page.click('[data-act=resolved]');
  await page.fill('.modal textarea', 'Conferido, número correto');
  await page.click('.modal [data-act=yes]');
  await page.waitForSelector('.empty');
  ok((await page.evaluate(() => window.__mockDb().reports[0].status)) === 'resolved', 'admin resolve denúncia');
  // app administrativo: VIP e avisos
  ok(await page.locator('.admin-tabbar').isVisible(), 'app admin: menu de baixo aparece depois do login');
  await page.goto(base + '/admin/#/admin/vip');
  await page.waitForSelector('[data-plan=mensal]');
  await page.fill('[data-plan=mensal] [name=price]', '19,90');
  await page.click('[data-plan=mensal] button[type=submit]');
  await page.waitForFunction(() => window.__mockDb().vip_plans.find((p) => p.code === 'mensal').price === 19.9);
  ok(true, 'app admin: muda o preço do VIP mensal');
  await page.evaluate(() => { const db = window.__mockDb(); db.vip_plans.find((p) => p.code === 'mensal').price = 14.9; localStorage.setItem('mockdb', JSON.stringify(db)); });
  await snap(page, '26-admin-vip.png', true);
  await page.goto(base + '/admin/#/admin/avisos');
  await page.waitForSelector('[data-bc]');
  await page.fill('[data-bc] [name=title]', 'Novidade no Conecta Manaus!'); await page.fill('[data-bc] [name=body]', 'Agora tem feed.');
  await page.click('[data-bc] button[type=submit]');
  await page.click('.modal [data-act=yes]');
  await page.waitForFunction(() => window.__mockDb().notifications.some((n) => n.type === 'broadcast' && n.title === 'Novidade no Conecta Manaus!'));
  ok(true, 'app admin: aviso geral enviado');
  await page.goto(base + '/admin/#/admin/seguranca');
  await page.waitForSelector('.sec-card');
  ok((await text(page, '.sec-card')).includes('Desligada'), 'app admin: Segurança mostra a verificação em 2 etapas desligada');
  ok(await page.locator('[data-em-start]').isVisible(), 'app admin: botão para ativar 2 etapas por e-mail');
  ok((await page.locator('#tab-security').innerText()) === '1', 'app admin: lembrete na aba Segurança enquanto 2 etapas estiver desligada');
  await snap(page, '28-admin-seguranca.png', true);
  // 2 etapas por e-mail
  ok((await text(page, '.sec-card')).includes('@'), 'app admin: mostra o e-mail que vai receber o código');
  await page.click('[data-em-start]');
  await page.waitForSelector('[data-em-code]');
  ok((await page.evaluate(() => window.__emailSends)) === 1, 'app admin: código mandado por e-mail');
  await page.fill('[data-em-code] [name=code]', '000000'); await page.click('[data-em-code] button[type=submit]');
  await page.waitForSelector('.toast');
  ok(await page.locator('[data-em-code]').isVisible(), 'app admin: código errado não liga as 2 etapas');
  await page.fill('[data-em-code] [name=code]', '654321'); await page.click('[data-em-code] button[type=submit]');
  await page.waitForFunction(() => document.querySelector('.sec-card')?.textContent.includes('Ligada por e-mail'));
  ok(true, 'app admin: 2 etapas ligada por e-mail');
  await page.waitForFunction(() => document.querySelector('#tab-security')?.hidden);
  ok(true, 'app admin: lembrete da aba Segurança some depois de ligar');
  await snap(page, '28b-admin-email-ligado.png', true);
  await page.evaluate(() => window.__newLogin());
  await page.goto(base + '/admin/#/admin/resumo'); await page.reload();
  await page.waitForSelector('[data-mfa] [name=code]');
  ok((await text(page, '.auth-card')).includes('Código por e-mail'), 'app admin: novo login pede o código do e-mail');
  await page.waitForFunction(() => window.__emailSends >= 1);
  ok(true, 'app admin: código mandado sozinho ao abrir');
  await snap(page, '28c-admin-codigo-email.png', true);
  await page.fill('[data-mfa] [name=code]', '999999'); await page.click('[data-mfa] button[type=submit]');
  await page.waitForSelector('[data-mfa] [data-err]:not([hidden])');
  ok((await text(page, '[data-mfa] [data-err]')).includes('errado'), 'app admin: código errado bloqueado na entrada');
  await page.fill('[data-mfa] [name=code]', '654321'); await page.click('[data-mfa] button[type=submit]');
  await page.waitForSelector('[data-mfa]', { state: 'detached' });
  ok(!(await page.locator('.auth-card').count()), 'app admin: com o código do e-mail o painel abre');
  await snap(page, '27-admin-avisos.png');

  // ------------------------------------------------------------------
  step('11. Layout em telas pequenas (360px) e desktop');
  const routes = ['/#/', '/#/buscar', '/#/cadastrar', '/#/entrar', '/#/minha-conta', '/admin/#/admin/profissionais', '/admin/#/admin/categorias', '/admin/#/admin/denuncias', '/admin/#/admin/vip', '/admin/#/admin/avisos'];
  const small = await newPage(browser, base, { viewport: { width: 360, height: 740 } });
  await small.page.goto(base + '/');
  await small.page.evaluate(([db]) => localStorage.setItem('mockdb', db), [JSON.stringify(await page.evaluate(() => window.__mockDb()))]);
  for (const r of routes) {
    await small.page.goto(base + r); await small.page.reload();
    await small.page.waitForTimeout(250);
    ok(await noOverflow(small.page), `360px sem rolagem horizontal: ${r}`);
  }
  await small.page.goto(base + `/#/profissional/${w1.id}`); await small.page.reload(); await small.page.waitForSelector('.profile-hero');
  ok(await noOverflow(small.page), '360px sem rolagem horizontal: perfil');
  const botTouch = await small.page.evaluate(() => { const b = document.querySelector('.wa-sticky a').getBoundingClientRect(); return b.height; });
  ok(botTouch >= 56, 'botão WhatsApp grande (' + Math.round(botTouch) + 'px de altura)');
  await small.context.close();
  const desk = await newPage(browser, base, { viewport: { width: 1280, height: 900 } });
  await desk.page.goto(base + '/');
  await desk.page.evaluate(([db]) => localStorage.setItem('mockdb', db), [JSON.stringify(await page.evaluate(() => window.__mockDb()))]);
  await desk.page.reload(); await desk.page.waitForSelector('.worker-card');
  ok(await noOverflow(desk.page), 'desktop sem rolagem horizontal');
  ok(await desk.page.locator('.nav-desktop').isVisible() && !(await desk.page.locator('.tabbar').isVisible()), 'desktop: menu no topo, sem barra inferior');
  await snap(desk.page, '15-home-desktop.png');
  await desk.page.goto(base + `/#/profissional/${w1.id}`); await desk.page.waitForSelector('.profile-hero');
  await snap(desk.page, '16-perfil-desktop.png', true);
  allErrors.push(...desk.page.errors);
  await desk.context.close();

  // ------------------------------------------------------------------
  step('12. Confirmação de e-mail por código (6 dígitos) e recuperação de senha');
  const c = await newPage(browser, base, { mock: { confirmEmail: true } });
  await c.page.goto(base + '/#/cadastrar'); await c.page.waitForSelector('[data-auth]');
  await c.page.click('[data-mode=signup]');
  await c.page.fill('#email', 'novo@teste.com'); await c.page.fill('#password', 'senha123'); await c.page.check('[data-terms]'); await c.page.click('button[type=submit]');
  await c.page.waitForSelector('#code');
  ok((await text(c.page, '.auth-card')).includes('Digite o código') && (await text(c.page, '.auth-card')).includes('novo@teste.com'), 'após criar conta: pede o código enviado por e-mail');
  ok((await c.page.evaluate(() => window.__sentCodes)) === 1, 'um e-mail com código foi enviado');
  ok(await c.page.locator('[data-resend]').isDisabled(), '"Reenviar código" começa bloqueado (espera 60 s)');
  await c.page.fill('#code', '12ab34'); // letras são ignoradas
  ok((await c.page.inputValue('#code')) === '1234', 'só aceita números no campo do código');
  await c.page.fill('#code', '000000');
  await c.page.waitForSelector('[data-err=code]:not([hidden])');
  ok((await c.page.locator('[data-err=code]').innerText()).includes('errado ou vencido'), 'código errado: mensagem clara');
  ok((await c.page.locator('[data-avatar]').count()) === 0, 'código errado NÃO libera o cadastro');
  await c.page.fill('#code', '123456');
  await c.page.waitForSelector('[data-avatar]', { timeout: 15000 });
  ok(true, 'código certo: confirma o e-mail e abre o formulário de cadastro do serviço');
  // quem tenta entrar sem ter confirmado cai na tela do código
  await c.page.evaluate(() => localStorage.removeItem('mocksession'));
  await c.page.goto(base + '/#/cadastrar'); await c.page.reload(); await c.page.waitForSelector('[data-auth]');
  await c.page.click('[data-mode=signup]');
  await c.page.fill('#email', 'outro@teste.com'); await c.page.fill('#password', 'senha123'); await c.page.check('[data-terms]'); await c.page.click('button[type=submit]');
  await c.page.waitForSelector('#code');
  await c.page.click('[data-back]');
  await c.page.waitForSelector('[data-forgot]');
  await c.page.fill('#email', 'outro@teste.com'); await c.page.fill('#password', 'senha123'); await c.page.click('button[type=submit]');
  await c.page.waitForSelector('#code');
  ok((await text(c.page, '.auth-card')).includes('ainda não foi confirmado'), 'login sem e-mail confirmado: avisa e pede o código');
  await c.page.fill('#code', '654321');
  await c.page.waitForSelector('[data-avatar]', { timeout: 15000 });
  ok(true, 'código do novo envio também confirma');
  await c.page.evaluate(() => localStorage.removeItem('mocksession'));
  await c.page.goto(base + '/#/entrar'); await c.page.reload(); await c.page.waitForSelector('[data-forgot]');
  await c.page.click('[data-forgot]');
  await c.page.fill('#fp-email', 'novo@teste.com'); await c.page.click('.modal button[type=submit]');
  await c.page.waitForSelector('.modal .success-hero');
  ok((await c.page.evaluate(() => window.__resetRequested)) === 'novo@teste.com', 'recuperação de senha solicita o e-mail');
  allErrors.push(...c.page.errors);
  await c.context.close();

  // ------------------------------------------------------------------
  step('13b. Rede social: seguir, avaliar, chat, feed, notificações e VIP');
  const so = await newPage(browser, base);
  const P = so.page;
  await P.goto(base + '/');
  await P.waitForSelector('.hero');
  const workerId = await P.evaluate(() => {
    const db = window.__mockDb();
    const u = { id: crypto.randomUUID(), email: 'ana@teste.com', password: 'senha123' }; db.users.push(u);
    const cat = db.categories[0];
    const w = { id: crypto.randomUUID(), user_id: u.id, full_name: 'Ana Pedreira', photo_path: null, profession: 'Pedreiro', category_id: cat.id, community: 'Centro',
      serves_communities: ['Centro'], description: 'Reformas e acabamentos com capricho.', services: ['Reboco'], whatsapp: '5593991234567', status: 'approved', featured: false,
      created_at: new Date().toISOString(), approved_at: new Date().toISOString() };
    db.workers.push(w); localStorage.setItem('mockdb', JSON.stringify(db)); return w.id;
  });
  const loginAs = async (email, signup = false) => {
    await P.evaluate(() => localStorage.removeItem('mocksession'));
    await P.goto(base + '/#/entrar'); await P.reload(); await P.waitForSelector('[data-auth] [data-form]');
    if (signup) await P.click('[data-mode=signup]');
    await P.fill('#email', email); await P.fill('#password', 'senha123'); if (signup) await P.check('[data-terms]'); await P.click('[data-form] button[type=submit]');
    await P.waitForFunction(() => !location.hash.startsWith('#/entrar'));
  };
  // cliente cria conta
  await loginAs('bia@teste.com', true);
  ok(await P.locator('#bell-link').isVisible(), 'logado: sininho aparece no cabeçalho (ou fica oculto no celular)'.replace(' (ou fica oculto no celular)', ''));
  await P.goto(base + '/#/profissional/' + workerId);
  await P.waitForSelector('[data-follow]');
  await P.click('[data-follow]');
  await P.waitForSelector('[data-follow][aria-pressed=true]');
  ok((await P.locator('[data-fcount]').innerText()) === '1', 'seguir: contador de seguidores sobe para 1');
  await P.waitForSelector('[data-write]');
  await P.click('[data-write]');
  await P.waitForSelector('#pn-name');
  ok(true, 'cliente sem nome: app pergunta "Como você quer ser chamado?"');
  await P.fill('#pn-name', 'Bia Cliente'); await P.click('.modal button[type=submit]');
  await P.waitForSelector('.review-form');
  await P.click('.star-pick [data-n="5"]');
  await P.fill('#rv-c', 'Trabalho caprichado <b>ótimo</b>');
  await P.click('.review-form button[type=submit]');
  await P.waitForSelector('.review-list li');
  ok((await text(P, '.review-list')).includes('Bia Cliente') && (await text(P, '.review-list')).includes('<b>ótimo</b>'), 'avaliação publicada com o nome e texto escapado (sem HTML)');
  ok((await text(P, '.rev-summary')).includes('5,0'), 'resumo mostra nota 5,0');
  ok((await P.locator('[data-write]').count()) === 0, 'não deixa avaliar duas vezes (vira "Editar")');
  await snap(P, '20-perfil-avaliacoes.png', true);
  await P.click('[data-chat]');
  await P.waitForSelector('.chat [data-form]');
  ok((await text(P, '.chat-head')).includes('Ana Pedreira'), 'chat abre com o profissional');
  await P.fill('#msg', 'Olá Ana, faz orçamento de muro?');
  await P.click('.chat-form button[type=submit]');
  await P.waitForSelector('.msg.mine');
  ok((await text(P, '.msg.mine')).includes('orçamento'), 'mensagem enviada aparece no chat');
  await snap(P, '21-chat.png');

  // profissional
  await loginAs('ana@teste.com');
  await P.goto(base + '/#/');
  await P.waitForFunction(() => !document.querySelector('#bell-badge').hidden);
  ok((await P.locator('#bell-badge').innerText()) === '2', 'sininho mostra 2 (avaliação + seguidor)');
  ok((await P.locator('#tab-msg-badge').innerText()) === '1', 'aba Mensagens mostra 1 não lida');
  await P.goto(base + '/#/notificacoes');
  await P.waitForSelector('.notif-list');
  const nt = await text(P, '.notif-list');
  ok(nt.includes('avaliou você') && nt.includes('começou a seguir'), 'notificações: avaliação e novo seguidor');
  await snap(P, '22-notificacoes.png');
  await P.goto(base + '/#/mensagens');
  await P.waitForSelector('.conv-list a.unread');
  ok((await text(P, '.conv-list')).includes('Bia Cliente'), 'profissional vê a conversa com o nome do cliente');
  await P.click('.conv-list a');
  await P.waitForSelector('.msg');
  ok((await P.locator('.chat-head .btn-wa').count()) === 0, 'profissional NÃO recebe o WhatsApp do cliente');
  await P.fill('#msg', 'Faço sim! Amanhã passo aí.'); await P.click('.chat-form button[type=submit]');
  await P.waitForSelector('.modal [data-agree]');
  ok((await text(P, '.modal')).includes('Regras da comunidade'), 'conta antiga: pede aceite dos Termos antes de mandar mensagem');
  await P.click('.modal [data-yes]');
  ok((await P.locator('.modal [data-err]').innerText()).includes('Marque a caixa'), 'não deixa continuar sem marcar o aceite');
  await P.check('.modal [data-agree]'); await P.click('.modal [data-yes]');
  await P.waitForFunction(() => !document.querySelector('.modal'));
  await P.fill('#msg', 'Faço sim! Amanhã passo aí.'); await P.click('.chat-form button[type=submit]');
  await P.waitForSelector('.msg.mine');
  await P.goto(base + '/#/feed');
  await P.waitForSelector('[data-composer]');
  await P.fill('#post-body', 'Muro novo finalizado hoje no Centro!');
  await P.click('[data-composer] button[type=submit]');
  await P.waitForSelector('[data-post]');
  ok((await text(P, '[data-list]')).includes('Muro novo'), 'profissional publica no feed');
  ok((await P.locator('.sort-chips .chip').count()) === 4 && (await text(P, '.chip.on')).includes('Aleatórias'), 'feed: ordem padrão "Aleatórias" e 4 opções');
  await P.click('.sort-chips .chip:nth-child(2)');
  await P.waitForFunction(() => location.hash.includes('ordem=recentes') && document.querySelector('.chip.on')?.textContent.includes('Recentes'));
  await P.waitForSelector('.tl-sep');
  ok((await text(P, '.tl-sep')).toLowerCase().includes('hoje'), 'Recentes: linha do tempo separa por dia ("Hoje")');
  await P.click('.sort-chips .chip:nth-child(3)');
  await P.waitForFunction(() => location.hash.includes('ordem=vistos') && document.querySelector('.chip.on')?.textContent.includes('Mais vistos'));
  ok(true, 'troca para "Mais vistos"');
  await P.goto(base + '/#/feed?ordem=antigos'); await P.waitForSelector('[data-post]');
  ok((await text(P, '.chip.on')).includes('Mais antigos'), 'opção "Mais antigos"');
  await P.evaluate((wid) => { const db = window.__mockDb(); db.workers.find((w) => w.id === wid).vip_until = new Date(Date.now() + 864e5 * 30).toISOString(); localStorage.setItem('mockdb', JSON.stringify(db)); }, workerId);
  await P.goto(base + '/#/feed'); await P.reload(); await P.waitForSelector('[data-post]');
  ok((await P.locator('.post.is-vip .post-vip-tag').count()) >= 1, 'publicação de VIP aparece em destaque dourado');
  ok((await text(P, '.tl-sep')).toLowerCase().includes('destaques vip'), 'VIPs no topo da linha do tempo');
  await snap(P, '25-feed-linha-do-tempo.png', true);
  await P.goto(base + '/#/profissional/' + workerId);
  await P.waitForSelector('[data-reply]');
  await P.click('[data-reply]'); await P.fill('.reply-form textarea', 'Obrigada, Bia!'); await P.click('.reply-form button');
  await P.waitForSelector('.rev-reply');
  ok((await text(P, '.rev-reply')).includes('Obrigada'), 'profissional responde a avaliação');
  ok((await P.locator('[data-follow]').count()) === 0, 'no próprio perfil não aparece "Seguir"');
  await P.goto(base + '/#/vip');
  await P.waitForSelector('.plan');
  ok((await P.locator('.plan').count()) === 2 && (await text(P, '.plans')).includes('14,90') && (await text(P, '.plans')).includes('149,00'), 'VIP: planos mensal R$ 14,90 e anual R$ 149,00');
  await snap(P, '23-vip.png', true);
  await P.click('[data-plan=mensal]');
  await P.waitForSelector('.alert.warn');
  ok((await P.evaluate(() => window.__invoked?.name + ':' + window.__invoked?.body?.plan)) === 'vip-checkout:mensal', 'VIP: botão pede o pagamento do plano certo ao servidor');
  ok((await text(P, '.vip-page')).includes('em análise'), 'VIP: volta do pagamento mostra a situação');
  // dentro do app da Google Play: sem compra do VIP
  await P.goto(base + '/?app=android#/vip'); await P.reload();
  await P.waitForSelector('.vip-page .perks');
  ok((await P.locator('[data-plan]').count()) === 0 && (await text(P, '.vip-page')).includes('não está disponível neste aplicativo'), 'app Android: VIP sem botão de compra (regra da Google Play)');
  await P.goto(base + '/#/');
  await P.waitForSelector('.hero-cta');
  ok((await P.locator('.vip-strip').count()) === 0, 'app Android: sem chamada para comprar VIP na página inicial');
  await P.evaluate(() => sessionStorage.removeItem('pc_android_app'));

  // cliente vê o feed de quem segue, curte e comenta
  await loginAs('bia@teste.com');
  await P.goto(base + '/#/feed?ver=seguindo');
  await P.waitForSelector('[data-post]');
  await P.click('[data-like]');
  await P.waitForSelector('[data-like].on');
  ok((await P.locator('[data-like-n]').innerText()) === '1', 'curtir: contador sobe');
  await P.click('[data-comments]');
  await P.waitForSelector('.comment-form');
  await P.fill('.comment-form input', 'Ficou lindo!'); await P.click('.comment-form button');
  await P.waitForSelector('.comment-list li');
  ok((await text(P, '.comment-list')).includes('Ficou lindo'), 'comentário publicado');
  ok((await P.locator('[data-com-n]').innerText()) === '1', 'contador de comentários sobe');
  await snap(P, '24-feed.png', true);
  await P.goto(base + '/#/notificacoes');
  await P.waitForSelector('.notif-list');
  ok((await text(P, '.notif-list')).includes('respondeu sua avaliação') && (await text(P, '.notif-list')).includes('nova publicação'), 'cliente avisada da resposta e da nova publicação');
  ok(await noOverflow(P), 'sem rolagem horizontal nas telas novas (390px)');
  // denunciar e bloquear (exigência da Play Store)
  await P.goto(base + '/#/feed');
  await P.waitForSelector('[data-post-more]');
  await P.click('[data-post-more]');
  await P.waitForSelector('.modal [data-report]');
  await P.click('.modal [data-report]');
  await P.selectOption('#cr-reason', 'spam'); await P.fill('#cr-det', 'propaganda');
  await P.click('.modal button[type=submit]');
  await P.waitForFunction(() => !document.querySelector('.modal'));
  ok(await P.evaluate(() => window.__mockDb().content_reports.some((r) => r.target_type === 'post' && r.reason === 'spam')), 'denúncia de publicação enviada');
  await P.click('[data-post-more]');
  await P.click('.modal [data-block]');
  await P.waitForFunction(() => !document.querySelector('[data-post]'));
  ok(true, 'bloquear: publicações da pessoa somem do feed');
  await P.goto(base + '/#/minha-conta');
  await P.waitForSelector('[data-unblock]');
  ok((await text(P, '[data-blocks]')).includes('Ana Pedreira'), 'bloqueada aparece em "Pessoas bloqueadas"');
  await P.click('[data-unblock]');
  await P.waitForFunction(() => !document.querySelector('[data-unblock]'));
  ok(true, 'desbloquear funciona');
  await P.goto(base + '/termos.html');
  ok((await text(P, 'h1')).includes('Termos de Uso'), 'página de Termos de Uso publicada');
  allErrors.push(...P.errors);
  await so.context.close();

  // ------------------------------------------------------------------
  step('13c. Indique e ganhe: link próprio, convite pelo link, painel');
  {
    const r = await newPage(browser, base);
    const R = r.page;
    const login = async (email, signup = false, url = '/#/entrar') => {
      await R.evaluate(() => localStorage.removeItem('mocksession'));
      await R.goto(base + url); await R.reload(); await R.waitForSelector('[data-auth] [data-form]');
      if (signup) await R.click('[data-mode=signup]');
      await R.fill('#email', email); await R.fill('#password', 'senha123'); if (signup) await R.check('[data-terms]');
      await R.click('[data-form] button[type=submit]');
    };
    await R.goto(base + '/'); await R.waitForSelector('.hero');
    await login('indicador@teste.com', true);
    await R.waitForFunction(() => !location.hash.startsWith('#/entrar'));
    await R.goto(base + '/#/minha-conta'); await R.waitForSelector('.ref-banner');
    ok((await text(R, '.ref-banner')).includes('Indique e ganhe'), 'Minha conta mostra o atalho "Indique e ganhe"');
    await R.click('.ref-banner'); await R.waitForSelector('[data-link]');
    const link = await R.inputValue('[data-link]');
    ok(/\/\?ref=[A-Z2-9]{7}$/.test(link), 'link próprio com código: ' + link);
    ok((await text(R, '.ref-count')).includes('0 de 5'), 'progresso começa em 0 de 5');
    ok((await R.getAttribute('.btn-wa', 'href')).includes(encodeURIComponent(link)), 'botão do WhatsApp leva o link');
    await snap(R, '30-indicar.png', true);
    ok(await noOverflow(R), 'tela de indicação sem rolagem lateral');
    // convidado abre o link, cria a conta
    await R.evaluate(() => localStorage.removeItem('mocksession'));
    const code = link.split('ref=')[1];
    await R.goto(base + '/?ref=' + code + '#/'); await R.reload(); await R.waitForSelector('.hero');
    ok(!R.url().includes('ref='), 'código sai da barra de endereço');
    ok(await R.evaluate(() => !!localStorage.getItem('pc.ref')), 'convite guardado no aparelho');
    await login('convidado@teste.com', true, '/#/entrar');
    await R.waitForFunction(() => !localStorage.getItem('pc.ref'));
    ok(true, 'convite registrado depois do cadastro');
    await login('indicador@teste.com');
    await R.waitForFunction(() => !location.hash.startsWith('#/entrar'));
    await R.goto(base + '/#/indicar'); await R.waitForSelector('.ref-people li');
    ok((await text(R, '.ref-people')).includes('Ainda não cadastrou'), 'painel mostra o convidado (ainda sem cadastro de serviço)');
    ok((await text(R, '.stat-row')).startsWith('1'), 'contador: 1 entrou pelo link');
    allErrors.push(...R.errors);
    await r.context.close();
  }

  step('13d. Interação: pedidos, status de 24 h, mural, conquistas');
  {
    const x = await newPage(browser, base);
    const X = x.page;
    await X.goto(base + '/'); await X.waitForSelector('.hero');
    const seeded = await X.evaluate(() => {
      const db = window.__mockDb();
      const u = { id: crypto.randomUUID(), email: 'paulo@teste.com', password: 'senha123' }; db.users.push(u);
      const cat = db.categories[0];
      const w = { id: crypto.randomUUID(), user_id: u.id, full_name: 'Paulo Pedreiro', photo_path: null, profession: 'Pedreiro', category_id: cat.id, community: 'Centro',
        serves_communities: ['Centro'], description: 'Reformas e acabamentos com capricho em toda a região.', services: ['Reboco'], whatsapp: '5593991230000', status: 'approved', featured: false,
        created_at: new Date().toISOString(), approved_at: new Date().toISOString() };
      db.workers.push(w); db.terms_acceptance.push({ user_id: u.id, version: '2026-11' }); localStorage.setItem('mockdb', JSON.stringify(db));
      return { catName: cat.name, wid: w.id };
    });
    const loginX = async (email, signup = false) => {
      await X.evaluate(() => localStorage.removeItem('mocksession'));
      await X.goto(base + '/#/entrar'); await X.reload(); await X.waitForSelector('[data-auth] [data-form]');
      if (signup) await X.click('[data-mode=signup]');
      await X.fill('#email', email); await X.fill('#password', 'senha123'); if (signup) await X.check('[data-terms]');
      await X.click('[data-form] button[type=submit]');
      await X.waitForFunction(() => !location.hash.startsWith('#/entrar'));
    };
    // visitante vê a página de pedidos e o mural, mas precisa entrar para pedir
    await X.goto(base + '/#/pedidos'); await X.waitForSelector('[data-new]');
    await X.click('[data-new]');
    await X.waitForFunction(() => location.hash.startsWith('#/entrar'));
    ok(true, 'visitante: "Pedir um profissional" leva para entrar');

    // cliente faz o pedido
    await loginX('cliente.pedido@teste.com', true);
    await X.goto(base + '/#/pedidos'); await X.waitForSelector('[data-new]');
    await X.click('[data-new]');
    await X.waitForSelector('#pn-name');
    await X.fill('#pn-name', 'Carla Cliente'); await X.click('.modal button[type=submit]');
    await X.waitForSelector('#rq-title');
    await X.selectOption('#rq-com', 'Centro');
    await X.fill('#rq-title', 'Preciso de pedreiro <i>urgente</i>'); await X.fill('#rq-body', 'Reformar o banheiro');
    await X.click('.modal button[type=submit]');
    await X.waitForSelector('.req');
    ok((await text(X, '.req-title')).includes('<i>urgente</i>'), 'pedido publicado (texto escapado, sem HTML)');
    ok((await text(X, '.req')).includes('Centro'), 'pedido mostra a comunidade');
    await snap(X, '40-pedidos.png', true);

    // mural: cliente publica, comenta e curte
    await X.goto(base + '/#/mural'); await X.waitForSelector('[data-composer]');
    await X.fill('#mu-body', 'Doo um sofá em bom estado, retirar no Cipoal');
    await X.selectOption('[data-composer] select[name=kind]', 'doacao');
    await X.click('[data-composer] button[type=submit]');
    await X.waitForSelector('.mural-post');
    ok((await text(X, '.mural-post')).includes('Doo um sofá') && (await text(X, '.mural-post')).includes('Doação'), 'aviso publicado no mural com o tipo');
    await X.click('.mural-post [data-like]');
    await X.waitForSelector('.mural-post [data-like][aria-pressed=true]');
    ok((await text(X, '.mural-post [data-like-n]')) === '1', 'curtida no mural conta 1');
    await X.click('.mural-post [data-comments]'); await X.waitForSelector('[data-cf]');
    await X.fill('[data-cf] input', 'Tenho interesse!'); await X.click('[data-cf] button[type=submit]');
    await X.waitForSelector('.comment-list li');
    ok((await text(X, '.comment-list')).includes('Tenho interesse!'), 'comentário no mural aparece');
    await snap(X, '41-mural.png', true);
    await X.goto(base + '/#/mural?tipo=venda'); await X.waitForSelector('.sort-chips');
    ok((await X.locator('.mural-post').count()) === 0, 'filtro por tipo esconde avisos de outro tipo');

    // profissional recebe aviso, responde e posta status
    await loginX('paulo@teste.com');
    await X.goto(base + '/#/notificacoes'); await X.waitForSelector('.notif-list li, .notif-ico');
    ok((await text(X, 'main, #app')).includes('Novo pedido'), 'profissional da área foi avisado do pedido');
    await X.goto(base + '/#/pedidos'); await X.waitForSelector('.req');
    ok((await X.locator('.req.for-me').count()) === 1, 'pedido marcado como "da sua área"');
    await X.click('[data-reply]'); await X.waitForSelector('#rp-body');
    await X.fill('#rp-body', 'Faço sim! Posso ir amanhã às 8h.'); await X.click('.modal button[type=submit]');
    await X.waitForSelector('.req .pill:has-text("Você respondeu")');
    ok(true, 'profissional respondeu ao pedido');
    await X.goto(base + '/#/'); await X.waitForSelector('[data-add]');
    await X.click('[data-add]'); await X.waitForSelector('#st-body');
    await X.fill('#st-body', 'Hoje tem vaga na agenda!'); await X.click('.modal button[type=submit]');
    await X.waitForSelector('[data-open]');
    ok((await text(X, '.status-bar')).includes('Você'), 'status publicado aparece na faixa do início');
    await X.click('[data-open]'); await X.waitForSelector('.story-text');
    ok((await text(X, '.story-text')).includes('vaga na agenda'), 'visualizador mostra o texto do status');
    await snap(X, '42-status.png');
    await X.click('[data-del]'); await X.click('.modal [data-act=yes]');
    await X.waitForFunction(() => !document.querySelector('[data-open]'));
    ok(true, 'status apagado some da faixa');
    await X.waitForSelector('.week-card');
    ok((await text(X, '.week-card')).includes('Paulo Pedreiro'), 'início mostra o profissional da semana');
    await X.goto(base + '/#/minha-conta'); await X.waitForSelector('.ach-grid');
    ok((await X.locator('.ach').count()) === 9, 'Minha conta mostra as 9 conquistas');

    // cliente vê a resposta
    await loginX('cliente.pedido@teste.com');
    await X.goto(base + '/#/pedidos?meus=1'); await X.waitForSelector('[data-replies]');
    await X.click('[data-replies]'); await X.waitForSelector('.reply-list li');
    ok((await text(X, '.reply-list')).includes('Posso ir amanhã'), 'cliente vê a resposta do profissional');
    ok((await X.locator('.reply-list .btn-wa').count()) === 1, 'resposta traz o botão de WhatsApp');
    await X.click('[data-close]');
    await X.waitForSelector('.req .pill:has-text("Encerrado")');
    ok(true, 'cliente encerra o pedido');
    ok(await noOverflow(X), 'sem rolagem lateral');
    allErrors.push(...X.errors);
    await x.context.close();
  }

  step('13e. Enquetes: admin cria, comunidade vota, resultado público');
  {
    const e = await newPage(browser, base);
    const E = e.page;
    const adminLogin = async () => {
      await E.evaluate(() => localStorage.removeItem('mocksession'));
      await E.goto(base + '/admin/#/admin/enquetes'); await E.reload();
      await E.waitForSelector('#email'); await E.fill('#email', 'admin@planalto.test'); await E.fill('#password', 'admin123');
      await E.click('button[type=submit]'); await E.waitForSelector('[data-pf]');
    };
    const clientLogin = async (email, signup) => {
      await E.evaluate(() => localStorage.removeItem('mocksession'));
      await E.goto(base + '/#/entrar'); await E.reload(); await E.waitForSelector('[data-auth] [data-form]');
      if (signup) await E.click('[data-mode=signup]');
      await E.fill('#email', email); await E.fill('#password', 'senha123'); if (signup) await E.check('[data-terms]');
      await E.click('[data-form] button[type=submit]');
      await E.waitForFunction(() => !location.hash.startsWith('#/entrar'));
    };
    await E.goto(base + '/'); await E.waitForSelector('.hero');
    await adminLogin();
    // validações do formulário
    await E.fill('[data-pf] input[name=q]', 'Qual serviço falta no Planalto?');
    await E.fill('[data-pf] [data-o] >> nth=0', 'Eletricista');
    await E.click('[data-pf] button[type=submit]');
    ok((await E.locator('[data-pl] .poll').count()) === 0, 'admin: com 1 opção a enquete NÃO é criada');
    await E.fill('[data-pf] [data-o] >> nth=1', 'Encanador');
    await E.click('[data-add]'); await E.fill('[data-pf] [data-o] >> nth=2', 'Mecânico <b>x</b>');
    await E.click('[data-pf] button[type=submit]');
    await E.waitForSelector('[data-pl] .poll');
    ok((await text(E, '[data-pl] .poll')).includes('Qual serviço falta no Planalto?'), 'admin: enquete publicada aparece na lista');
    ok((await text(E, '[data-pl] .poll')).includes('Mecânico <b>x</b>'), 'opção é escapada (sem HTML)');
    await snap(E, '43-admin-enquetes.png', true);

    // visitante vê na página inicial, mas precisa entrar para votar
    await E.evaluate(() => localStorage.removeItem('mocksession'));
    await E.goto(base + '/#/'); await E.reload(); await E.waitForSelector('[data-polls] .poll');
    ok((await E.locator('[data-polls] .poll-opt').count()) === 3, 'início mostra a enquete com 3 opções');
    await E.click('[data-polls] .poll-opt >> nth=0');
    await E.waitForFunction(() => location.hash.startsWith('#/entrar'));
    ok(true, 'visitante: votar leva para entrar');

    // cliente vota (uma vez) e vê o resultado
    await clientLogin('votante@teste.com', true);
    await E.goto(base + '/#/enquetes'); await E.waitForSelector('.poll-opt');
    await E.click('.poll-opt >> nth=1');
    await E.waitForSelector('#pn-name, .poll-bar');
    if (await E.locator('#pn-name').count()) {
      await E.fill('#pn-name', 'Vera Votante'); await E.click('.modal button[type=submit]');
      await E.waitForSelector('.poll-bar', { timeout: 5000 }).catch(async () => { await E.click('.poll-opt >> nth=1'); });
    }
    await E.waitForSelector('.poll-bar');
    ok((await E.locator('.poll-opt').count()) === 0, 'depois de votar as opções viram barras');
    ok((await text(E, '.poll-bar.mine')).includes('Encanador') && (await text(E, '.poll-bar.mine')).includes('100%'), 'meu voto aparece marcado com 100%');
    ok((await text(E, '.poll-thanks')).includes('Obrigado'), 'mensagem de agradecimento');
    await snap(E, '44-enquete-resultado.png', true);
    ok((await E.evaluate(() => window.__mockDb().poll_votes.length)) === 1, 'um voto gravado');

    // admin vê o resultado e encerra; ninguém mais vota; depois apaga
    await adminLogin();
    await E.waitForSelector('[data-pl] .poll');
    ok((await text(E, '[data-pl] .poll')).includes('1 voto'), 'admin vê 1 voto');
    await E.click('[data-toggle]'); await E.waitForSelector('[data-pl] .poll.closed');
    ok((await text(E, '[data-pl] .poll')).includes('Encerrada'), 'admin encerra a enquete');
    await E.evaluate(() => localStorage.removeItem('mocksession'));
    await E.goto(base + '/#/'); await E.reload(); await E.waitForSelector('.hero');
    await E.waitForTimeout(300);
    ok((await E.locator('[data-polls] .poll').count()) === 0, 'enquete encerrada some do início');
    await adminLogin(); await E.waitForSelector('[data-pl] .poll');
    await E.click('[data-del]'); await E.click('.modal [data-act=yes]');
    await E.waitForFunction(() => !document.querySelector('[data-pl] .poll'));
    ok((await E.evaluate(() => window.__mockDb().polls.length + window.__mockDb().poll_votes.length)) === 0, 'admin apaga a enquete e os votos');
    allErrors.push(...E.errors);
    await e.context.close();
  }

  step('13f. Extras do admin: profissional da semana, avisos agendados, sugestões, planilha');
  {
    const e = await newPage(browser, base);
    const E = e.page;
    const adminGo = async (tab, sel) => {
      await E.evaluate(() => localStorage.removeItem('mocksession'));
      await E.goto(base + '/admin/#/admin/' + tab); await E.reload();
      await E.waitForSelector('#email'); await E.fill('#email', 'admin@planalto.test'); await E.fill('#password', 'admin123');
      await E.click('button[type=submit]'); await E.waitForSelector(sel);
    };
    await E.goto(base + '/'); await E.waitForSelector('.hero');
    // modelo de enquete preenche o formulário
    await adminGo('enquetes', '[data-pf]');
    await E.click('[data-tpl] .chip-btn >> nth=2');
    ok((await E.inputValue('[data-pf] input[name=q]')).includes('contratou'), 'modelo de enquete preenche a pergunta');
    ok((await E.locator('[data-pf] [data-o]').count()) === 3, 'modelo de enquete preenche as 3 opções');
    // profissional da semana
    await E.evaluate(() => { const d = window.__mockDb(); d.workers.push({ id: 'aaaaaaaa-0000-4000-8000-000000000001', user_id: d.users[0].id, full_name: 'Carlos Pedreiro', profession: 'Pedreiro', community: 'Centro', serves_communities: ['Centro'], description: 'Faço reformas em geral.', services: [], whatsapp: '5593991234567', status: 'approved', featured: false, vip_until: null, created_at: new Date().toISOString(), approved_at: new Date().toISOString() }); });
    await E.evaluate(() => { location.hash = '#/admin/semana'; });
    await E.waitForSelector('[data-sp]');
    const nOpts = await E.locator('[data-sp] select[name=w] option').count();
    ok(nOpts >= 2, 'admin vê profissionais aprovados para destacar');
    await E.click('[data-sp] button[type=submit]');
    ok((await E.evaluate(() => window.__mockDb().spotlight.length)) === 0, 'sem escolher profissional nada é criado');
    await E.selectOption('[data-sp] select[name=w]', { index: 1 });
    await E.fill('[data-sp] textarea[name=blurb]', 'Atende rápido e com capricho <i>x</i>');
    await E.click('[data-sp] button[type=submit]');
    await E.waitForSelector('[data-clear]');
    ok((await E.evaluate(() => window.__mockDb().spotlight.length)) === 1, 'profissional da semana definido');
    await snap(E, '45-admin-semana.png', true);
    await E.evaluate(() => localStorage.removeItem('mocksession'));
    await E.goto(base + '/#/'); await E.reload(); await E.waitForSelector('.week-card');
    ok((await text(E, '.week-card .week-blurb')).includes('Atende rápido e com capricho <i>x</i>'), 'início mostra a frase do admin (escapada)');
    // avisos agendados
    await adminGo('avisos', '[data-bc]');
    await E.fill('[data-bc] input[name=title]', 'Bom fim de semana!');
    await E.selectOption('[data-bc] select[name=when]', 'later');
    await E.fill('[data-bc] input[name=at]', '2020-01-01T10:00');
    await E.click('[data-bc] button[type=submit]');
    ok((await E.evaluate(() => window.__mockDb().scheduled.length)) === 0, 'horário no passado NÃO agenda');
    await E.fill('[data-bc] input[name=at]', new Date(Date.now() + 86400e3 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16));
    await E.click('[data-bc] button[type=submit]');
    await E.waitForSelector('[data-cancel]');
    ok((await E.evaluate(() => window.__mockDb().scheduled.length)) === 1, 'aviso agendado aparece na lista');
    await E.click('[data-atpl] .chip-btn >> nth=0');
    ok((await E.inputValue('[data-bc] input[name=title]')).includes('fim de semana'), 'modelo de aviso preenche o título');
    await E.click('[data-cancel]'); await E.click('.modal [data-act=yes]');
    await E.waitForFunction(() => !document.querySelector('[data-cancel]'));
    ok((await E.evaluate(() => window.__mockDb().scheduled.length)) === 0, 'cancelar remove o aviso agendado');
    // sugestão do site -> admin
    await E.evaluate(() => localStorage.removeItem('mocksession'));
    await E.goto(base + '/#/entrar'); await E.reload(); await E.waitForSelector('[data-auth] [data-form]');
    await E.click('[data-mode=signup]'); await E.fill('#email', 'sugere@teste.com'); await E.fill('#password', 'senha123'); await E.check('[data-terms]');
    await E.click('[data-form] button[type=submit]'); await E.waitForFunction(() => !location.hash.startsWith('#/entrar'));
    await E.goto(base + '/#/sugestoes'); await E.waitForSelector('[data-sf]');
    await E.fill('[data-sf] textarea', 'Quero ver <b>mais</b> categorias');
    await E.click('[data-sf] button[type=submit]');
    await E.waitForSelector('#pn-name', { timeout: 5000 }).catch(() => {});
    if (await E.locator('#pn-name').count()) { await E.fill('#pn-name', 'Sueli Sugere'); await E.click('.modal button[type=submit]'); }
    await E.waitForFunction(() => window.__mockDb().suggestions.length === 1, null, { timeout: 8000 });
    ok(true, 'sugestão enviada pelo site');
    await adminGo('sugestoes', '.sug-item');
    ok((await text(E, '.sug-item')).includes('Quero ver <b>mais</b> categorias'), 'admin lê a sugestão (escapada)');
    await E.click('.sug-item [data-st=done]');
    await E.waitForFunction(() => window.__mockDb().suggestions[0].status === 'done');
    ok(true, 'admin marca a sugestão como resolvida');
    // resumo mostra participação e planilha
    await E.goto(base + '/admin/#/admin/resumo'); await E.waitForSelector('.kpis');
    ok((await text(E, 'main, body')).includes('Participação da comunidade'), 'resumo mostra a participação da comunidade');
    await E.goto(base + '/admin/#/admin/profissionais'); await E.waitForSelector('[data-export]');
    await E.selectOption('#a-st', 'approved');
    const [dl] = await Promise.all([E.waitForEvent('download', { timeout: 8000 }), E.click('[data-export]')]);
    ok(/^profissionais-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), 'planilha de profissionais baixa como .csv');
    allErrors.push(...E.errors);
    await e.context.close();
  }

  step('13g. Novidades do ADM: todo mundo segue, cada novidade vira aviso');
  {
    const e = await newPage(browser, base);
    const E = e.page;
    const login = async (email, pass, signup) => {
      await E.evaluate(() => localStorage.removeItem('mocksession'));
      await E.goto(base + '/#/entrar'); await E.reload(); await E.waitForSelector('[data-auth] [data-form]');
      if (signup) await E.click('[data-mode=signup]');
      await E.fill('#email', email); await E.fill('#password', pass); if (signup) await E.check('[data-terms]');
      await E.click('[data-form] button[type=submit]'); await E.waitForFunction(() => !location.hash.startsWith('#/entrar'));
    };
    await E.goto(base + '/'); await E.waitForSelector('.hero');
    await login('seguidor1@teste.com', 'senha123', true);
    await login('seguidor2@teste.com', 'senha123', true);
    await E.evaluate(() => localStorage.removeItem('mocksession'));
    await E.goto(base + '/admin/#/admin/novidades'); await E.reload();
    await E.waitForSelector('#email'); await E.fill('#email', 'admin@planalto.test'); await E.fill('#password', 'admin123');
    await E.click('button[type=submit]'); await E.waitForSelector('[data-nf]');
    await E.click('[data-nf] button[type=submit]');
    ok((await E.evaluate(() => window.__mockDb().admin_news.length)) === 0, 'sem título nada é postado');
    await E.fill('[data-nf] input[name=title]', 'Chegou o Mural <b>novo</b>!');
    await E.fill('[data-nf] textarea[name=body]', 'Agora tem vagas e doações.');
    await E.click('[data-nf] button[type=submit]'); await E.click('.modal [data-act=yes]');
    await E.waitForSelector('[data-nl] .news-item');
    ok((await E.evaluate(() => window.__mockDb().admin_news.length)) === 1, 'admin posta a novidade');
    ok((await text(E, '[data-nl] .news-item')).includes('Chegou o Mural <b>novo</b>!'), 'título escapado (sem HTML)');
    ok((await E.evaluate(() => window.__mockDb().notifications.filter((n) => n.type === 'news').length)) >= 2, 'todos os seguidores recebem o aviso');
    await snap(E, '46-admin-novidades.png', true);
    // seguidor vê no sininho, no início e na página; pode deixar de seguir
    await login('seguidor1@teste.com', 'senha123', false);
    await E.goto(base + '/#/notificacoes'); await E.waitForSelector('.notif-list li');
    ok((await text(E, 'main, body')).includes('Chegou o Mural'), 'aviso da novidade aparece no sininho');
    await E.goto(base + '/#/'); await E.reload(); await E.waitForSelector('[data-news] .news-item');
    ok(true, 'início mostra a novidade mais recente');
    await E.goto(base + '/#/novidades'); await E.waitForSelector('[data-toggle]');
    ok((await text(E, '[data-follow]')).includes('Você segue o administrador'), 'todo mundo já começa seguindo');
    await E.click('[data-toggle]'); await E.waitForFunction(() => document.querySelector('[data-follow]').textContent.includes('Voltar a seguir'));
    ok((await E.evaluate(() => window.__mockDb().news_optout.length)) === 1, 'deixar de seguir é respeitado');
    // nova novidade não chega para quem deixou de seguir
    const before = await E.evaluate(() => window.__mockDb().notifications.filter((n) => n.type === 'news').length);
    await E.evaluate(() => localStorage.removeItem('mocksession'));
    await E.goto(base + '/admin/#/admin/novidades'); await E.reload();
    await E.waitForSelector('#email'); await E.fill('#email', 'admin@planalto.test'); await E.fill('#password', 'admin123');
    await E.click('button[type=submit]'); await E.waitForSelector('[data-nf]');
    await E.fill('[data-nf] input[name=title]', 'Segunda novidade'); await E.click('[data-nf] button[type=submit]'); await E.click('.modal [data-act=yes]');
    await E.waitForFunction(() => window.__mockDb().admin_news.length === 2);
    const after = await E.evaluate(() => window.__mockDb().notifications.filter((n) => n.type === 'news').length);
    ok(after - before >= 1 && after - before < before, 'quem deixou de seguir não recebe a nova novidade');
    await E.click('[data-del] >> nth=0'); await E.click('.modal [data-act=yes]');
    await E.waitForFunction(() => window.__mockDb().admin_news.length === 1);
    ok(true, 'admin apaga uma novidade');
    allErrors.push(...E.errors);
    await e.context.close();
  }

  step('13. Falha de envio de foto não perde o cadastro');
  const f = await newPage(browser, base, { mock: { failUpload: true } });
  await f.page.goto(base + '/');
  await signupAndRegister(f.page, base, { email: 'falha@teste.com', name: 'Pedro Santos', whatsapp: '93 99000-1111' });
  await f.page.click('[data-submit]');
  await f.page.waitForSelector('[data-err=form]:not([hidden])');
  ok((await f.page.locator('[data-err=form]').innerText()).length > 5, 'erro de upload mostrado ao usuário');
  ok((await f.page.inputValue('#f-name')) === 'Pedro Santos' && (await f.page.locator('[data-submit]').isEnabled()), 'formulário mantém os dados e permite tentar de novo');
  allErrors.push(...f.page.errors);
  await f.context.close();

  allErrors.push(...page.errors);
  step('14. Erros de console');
  const relevant = allErrors.filter((e) => !/Failed to load resource.*(404|wa\.me)/i.test(e));
  ok(relevant.length === 0, 'nenhum erro de JavaScript/console durante os testes' + (relevant.length ? ': ' + relevant.slice(0, 3).join(' | ') : ''));

  await browser.close();
  server.close();
  console.log(`\n==== ${passed} verificações OK, ${failed} falhas ====`);
  if (failed) { console.log('Falhas:\n - ' + failures.join('\n - ')); process.exit(1); }
})().catch((e) => { console.error('ERRO NO TESTE:', e); try { server.close(); } catch { /* */ } process.exit(2); });
