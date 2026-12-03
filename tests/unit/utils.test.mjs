import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWhatsapp, maskPhone, formatWhatsapp, whatsappLink, parseSearchQuery, extractCommunity, validateFullName, validateEmail, slugify, initials, timeAgo, friendlyError } from '../../js/utils.js';

test('WhatsApp: formatos aceitos', () => {
  for (const v of ['(93) 99999-9999', '93999999999', '+55 93 99999-9999', '5593999999999', '093 99999 9999']) {
    assert.deepEqual(normalizeWhatsapp(v), { ok: true, digits: '5593999999999' }, v);
  }
});
test('WhatsApp: rejeições', () => {
  for (const v of ['', 'abc', '9399999', '(93) 9999-9999', '(00) 99999-9999', '(10) 99999-9999', '(93) 89999-9999', '930999999999999']) {
    assert.equal(normalizeWhatsapp(v).ok, false, v);
  }
});
test('WhatsApp: DDD 55 (RS) não é confundido com código do país', () => {
  assert.equal(normalizeWhatsapp('55 99999-9999').digits, '5555999999999');
});
test('máscara e formatação', () => {
  assert.equal(maskPhone('93999999999'), '(93) 99999-9999');
  assert.equal(maskPhone('9'), '(9');
  assert.equal(formatWhatsapp('5593999999999'), '(93) 99999-9999');
});
test('link individual wa.me', () => {
  assert.equal(whatsappLink('5593999999999'), 'https://wa.me/5593999999999');
  assert.equal(whatsappLink('5593999999999', 'Olá!'), 'https://wa.me/5593999999999?text=Ol%C3%A1!');
  assert.equal(whatsappLink('123'), null);
  assert.notEqual(whatsappLink('5593911111111'), whatsappLink('5594922222222'));
});
test('pesquisa em linguagem natural', () => {
  const cases = {
    'Preciso de um pedreiro': ['pedreiro'], 'preciso de um motorista': ['motorista'], 'Preciso de um barbeiro': ['barbeiro'],
    'preciso de um eletricista': ['eletricista'], 'motoristas de van': ['motorista', 'van'], 'Eletricístas': ['eletricista'],
    'faxineira': ['diarista'], 'cabelereiro': ['cabeleireiro'], 'vendedores': ['vendedor'], 'caminhões': ['caminhao'], 'lojas': ['loja'],
    'preciso de um': [], '': [],
  };
  for (const [q, exp] of Object.entries(cases)) assert.deepEqual(parseSearchQuery(q), exp, q);
});
test('comunidade citada na frase', () => {
  assert.deepEqual(extractCommunity('barbeiro no Cipoal'), { community: 'Cipoal', rest: 'barbeiro no' });
  assert.equal(extractCommunity('pedreiro em São José').community, 'São José');
  assert.equal(extractCommunity('pedreiro em sao jose').community, 'São José');
  assert.equal(extractCommunity('pedreiro').community, null);
});
test('validações', () => {
  assert.ok(validateFullName('João'));
  assert.equal(validateFullName('João da Silva'), null);
  assert.ok(validateFullName('Joao 2 Silva'));
  assert.equal(validateEmail('a@b.com'), null);
  assert.ok(validateEmail('a@b'));
});
test('texto', () => {
  assert.equal(slugify('Serviços Gerais!'), 'servicos-gerais');
  assert.equal(initials('Maria de Souza'), 'MS');
  assert.equal(timeAgo(new Date(Date.now() - 3 * 864e5).toISOString()), 'há 3 dias');
  assert.match(friendlyError(new Error('Invalid login credentials')), /incorretos/);
  assert.match(friendlyError(new TypeError('Failed to fetch')), /conexão/);
});

import { parseVideoLink as __pvl } from '../../js/utils.js';
import { test as __t } from 'node:test';
import __a from 'node:assert/strict';
__t('parseVideoLink reconhece links de vídeo', () => {
  __a.deepEqual(__pvl('https://www.youtube.com/shorts/abcdefghijk'), { provider: 'youtube', ref: 'abcdefghijk' });
  __a.deepEqual(__pvl('https://youtu.be/abcdefghijk?si=x'), { provider: 'youtube', ref: 'abcdefghijk' });
  __a.deepEqual(__pvl('https://www.tiktok.com/@a/video/7234567890123456789'), { provider: 'tiktok', ref: '7234567890123456789' });
  __a.deepEqual(__pvl('https://www.instagram.com/reel/Cabc123xyz/?igsh=1'), { provider: 'instagram', ref: 'Cabc123xyz' });
  __a.equal(__pvl('https://www.facebook.com/reel/123456789012').provider, 'facebook');
  __a.equal(__pvl('https://vm.tiktok.com/abc/'), null);
  __a.equal(__pvl('https://evil.com/shorts/abcdefghijk'), null);
  __a.equal(__pvl('javascript:alert(1)'), null);
});
