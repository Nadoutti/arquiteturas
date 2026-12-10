import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, closeBrowser } from './helpers.mjs';

const eq = assert.deepEqual;
const BASE = 'flowchart LR\n    a["a"]\n    b["b"]\n    a --> b\n';
let app;
beforeEach(async () => { app = await startApp({ files: { 'loja/base': BASE } }); await app.open('loja/base'); });
afterEach(async () => { await app.stop(); });
after(closeBrowser);

const status = (text) => app.page.waitForFunction((t) => document.querySelector('#status')?.textContent === t, text);
const msg = (re) => app.page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#msg')?.textContent), re);
const add = async (name) => { await app.type(`a${name}`); await app.press('Enter'); await app.settle(); };
const answer = async (key) => { await app.type(key); await app.press('Enter'); };
const trash = () => { try { return readdirSync(join(app.dir, '.lixeira')).map((f) => readFileSync(join(app.dir, '.lixeira', f), 'utf8')); } catch { return []; } };
const focus = () => app.page.evaluate(() => window.dispatchEvent(new Event('focus')));

test('abrir não regrava', async () => {
  const before = statSync(join(app.dir, 'loja/base.mmd')).mtimeMs;
  await app.type('ljh'); await app.page.waitForTimeout(800);
  eq(statSync(join(app.dir, 'loja/base.mmd')).mtimeMs, before);
  eq(await app.text('#status'), 'salvo');
});

test('salva sozinho, e desfazer também', async () => {
  await add('novo');
  eq(await app.text('#status'), 'salvando');
  await status('salvo');
  assert.match(app.read('loja/base'), /novo\["novo"\]/);
  await app.type('u'); await status('salvando'); await status('salvo');
  eq(app.read('loja/base'), BASE);
});

test(':w salva na hora e :q volta ao início', async () => {
  await add('x');
  await app.type(':w'); await app.press('Enter');
  await status('salvo');
  assert.match(app.read('loja/base'), /x/);
  await add('y');
  await app.type(':q'); await app.press('Enter');
  await app.page.waitForFunction(() => location.hash === '#/');
  await app.page.waitForFunction(() => !window.arquiteturas.editor);
  assert.match(app.read('loja/base'), /"y"/);
});

test('conflito: r recarrega do disco', async () => {
  app.write('loja/base', 'flowchart LR\nfora\n');
  await add('x'); await msg('mudou fora');
  await answer('r'); await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes[0].name === 'fora');
  await app.page.waitForTimeout(700);
  eq(app.read('loja/base'), 'flowchart LR\nfora\n');
});

test('conflito: k mantém o do app', async () => {
  app.write('loja/base', 'flowchart LR\nfora\n');
  await add('x'); await msg('mudou fora');
  await answer('k'); await status('salvo');
  assert.match(app.read('loja/base'), /"x"/);
});

test('arquivo apagado por fora: k recria', async () => {
  rmSync(join(app.dir, 'loja/base.mmd'));
  await add('x'); await msg('apagado');
  await answer('k'); await status('salvo');
  assert.ok(app.exists('loja/base'));
});

test('arquivo apagado por fora, sem mudanças: k recria', async () => {
  rmSync(join(app.dir, 'loja/base.mmd'));
  await focus(); await msg('apagado');
  await answer('k'); await status('salvo');
  eq(app.read('loja/base'), BASE);
});

test('arquivo apagado por fora: r volta ao início', async () => {
  rmSync(join(app.dir, 'loja/base.mmd'));
  await add('x'); await msg('apagado');
  await answer('r');
  await app.page.waitForFunction(() => location.hash === '#/');
  assert.ok(!app.exists('loja/base'));
});

test('recarrega ao focar, mantendo a seleção', async () => {
  await app.type('l');
  app.write('loja/base', `${BASE}    b --> c\n`);
  await focus();
  await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes.length === 3);
  eq((await app.state()).current, 'b');
});

test('focar no meio de um nome não atrapalha', async () => {
  await app.type('onov');
  app.write('loja/base', `${BASE}    b --> c\n`);
  await focus(); await app.page.waitForTimeout(300);
  await app.type('o');
  eq(await app.page.inputValue('#insert'), 'novo');
});

test('fechar com mudança pendente não perde nada', async () => {
  await add('x');
  await app.page.goto('about:blank');
  await app.open('loja/base');
  await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes.some((n) => n.name === 'x'));
  await status('salvo');
  assert.match(app.read('loja/base'), /"x"/);
});

test('servidor fora do ar e de volta', async () => {
  await app.down();
  await add('x');
  await app.page.waitForFunction(() => /não salvo/.test(document.querySelector('#status').textContent));
  await app.up();
  await status('salvo');
  assert.match(app.read('loja/base'), /"x"/);
});

test('backup velho de um arquivo que mudou: pergunta', async () => {
  const seed = () => app.page.evaluate(() => localStorage.setItem('backup:loja/base', JSON.stringify({ text: 'flowchart LR\nguardado\n', hash: 'velho' })));
  await seed(); await app.page.reload(); await msg('não salva');
  await answer('r'); await app.page.waitForTimeout(700);
  eq(app.read('loja/base'), BASE);
  await seed(); await app.page.reload(); await msg('não salva');
  await answer('k'); await status('salvo');
  await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes[0].name === 'guardado');
  await app.page.waitForFunction(() => !localStorage.getItem('backup:loja/base'));
  assert.match(app.read('loja/base'), /guardado/);
});

test('diagrama de estados abre só para leitura', async () => {
  const text = 'stateDiagram-v2\n[*] --> A\n';
  app.write('estado', text); await app.open('estado');
  assert.match(await app.text('#notice'), /I/);
  await app.type('dd'); await app.page.waitForTimeout(700);
  eq(app.read('estado'), text);
});

test('trocar de desenho grava cada um no seu arquivo', async () => {
  app.write('outro', 'flowchart LR\nz\n');
  await add('x');
  await app.open('outro');
  await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes[0].name === 'z');
  await add('y'); await status('salvo');
  assert.match(app.read('loja/base'), /"x"/);
  assert.doesNotMatch(app.read('loja/base'), /"y"/);
  assert.match(app.read('outro'), /"y"/);
});

test('conflito no meio da digitação: as letras não respondem à pergunta', async () => {
  await app.type(':a > novo'); await app.press('Enter');
  app.write('loja/base', 'flowchart LR\nfora\n');
  await app.page.waitForFunction(() => document.querySelector('#status').textContent === 'não salvo');
  await app.type('api > kafka > servidor'); await app.press('Enter');
  await app.settle();
  eq(app.read('loja/base'), 'flowchart LR\nfora\n');
  assert.ok((await app.state()).nodes.includes('kafka'));
  await app.press('Escape'); await msg('mudou fora');
  await app.type('kjr'); await app.page.waitForTimeout(700); // sem Enter, nada acontece
  eq(app.read('loja/base'), 'flowchart LR\nfora\n');
  await answer('k'); await status('salvo');
  assert.match(app.read('loja/base'), /kafka/);
});

test('conflito durante um nome também espera', async () => {
  await add('x');
  app.write('loja/base', 'flowchart LR\nfora\n');
  await app.type('a');
  await app.page.waitForFunction(() => document.querySelector('#status').textContent === 'não salvo');
  await app.type('webhook rk');
  eq(await app.page.inputValue('#insert'), 'webhook rk');
  await app.press('Enter'); await msg('mudou fora');
  assert.ok((await app.state()).nodes.includes('webhook rk'));
});

test('a versão que perde o conflito fica na lixeira', async () => {
  app.write('loja/base', 'flowchart LR\nfora1\n');
  await add('daqui1'); await msg('mudou fora'); await answer('k'); await status('salvo');
  assert.ok(trash().some((t) => t.includes('fora1')));
  app.write('loja/base', 'flowchart LR\nfora2\n');
  await add('daqui2'); await msg('mudou fora'); await answer('r');
  await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes[0].name === 'fora2');
  assert.ok(trash().some((t) => t.includes('daqui2')));
});

test('voltar ao início com conflito pergunta antes', async () => {
  app.write('loja/base', 'flowchart LR\nfora\n');
  await add('x'); await app.type(' ff'); await msg('mudou fora');
  await answer('k'); await status('salvo');
  await app.type(' ff'); await app.page.waitForSelector('.home.ready');
});

test('sair sem conseguir salvar avisa no início', async () => {
  await app.page.route('**/api/drawing*', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, json: { error: 'disco cheio' } }) : r.continue()));
  await add('x'); await app.type(' ff');
  await app.page.waitForSelector('.home.ready'); await msg('não foi salvo');
});

const slow = (ms) => app.page.route('**/api/drawing*', async (r) => { if (r.request().method() === 'PUT') await new Promise((d) => setTimeout(d, ms)); await r.continue().catch(() => {}); });

test('trocar de tela de novo durante uma gravação lenta', async () => {
  app.write('outro', 'flowchart LR\nz\n');
  await slow(800);
  await add('x');
  await app.page.evaluate(() => { location.hash = '#/'; setTimeout(() => { location.hash = '#/d/outro'; }, 100); });
  await app.page.waitForTimeout(1600);
  eq((await app.state()).nodes, ['z']);
  assert.match(app.read('loja/base'), /"x"/);
});

test('editar enquanto sai não perde a mudança', async () => {
  const errors = []; app.page.on('pageerror', (e) => errors.push(e.message));
  await slow(700);
  await add('x'); await app.type(' ff'); await add('y');
  await app.page.waitForSelector('.home.ready');
  eq(errors, []);
  assert.match(app.read('loja/base'), /"y"/);
});

test('renomear leva junto a mudança que não foi salva', async () => {
  await app.page.route('**/api/drawing*', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, json: {} }) : r.continue()));
  await add('x'); await app.type(' ff'); await app.page.waitForSelector('.home.ready');
  await app.page.unroute('**/api/drawing*');
  await app.page.keyboard.type('kr'.replace('k', await app.page.evaluate(() => (document.querySelector('.current').dataset.at.endsWith('/') ? '' : 'k'))));
  await app.page.fill('#cmd', 'casa'); await app.press('Enter');
  await app.page.waitForSelector('[data-at="casa/base"]');
  await app.open('casa/base'); await status('salvo');
  await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes.some((n) => n.name === 'x'));
  eq(await app.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('backup:loja'))), []);
});

test('abrir com o servidor fora do ar avisa, em vez de ficar em branco', async () => {
  await app.page.goto(app.url); await app.page.reload(); await app.page.waitForSelector('.card');
  await app.down();
  await app.page.locator('.card').click();
  await msg('fora do ar');
  assert.ok(await app.page.isVisible('#bar'));
  await app.up();
});

test('recriar um arquivo somente leitura devolve o texto original', async () => {
  const text = 'flowchart LR\na --> b\nclassDef x fill:#fff\n';
  app.write('ro', text); await app.open('ro');
  rmSync(join(app.dir, 'ro.mmd'));
  await focus(); await msg('apagado'); await answer('k');
  await app.page.waitForFunction(() => !/apagado/.test(document.querySelector('#msg').textContent));
  await app.page.waitForTimeout(300);
  eq(app.read('ro'), text);
});

test('aviso do tema não esconde uma pergunta', async () => {
  app.write('loja/base', 'flowchart LR\nfora\n');
  await add('x'); await msg('mudou fora');
  (await import('node:fs')).writeFileSync(join(app.dir, 'tema.txt'), 'fundo = azul');
  await focus(); await app.page.waitForTimeout(400);
  assert.match(await app.text('#msg'), /mudou fora/);
});
