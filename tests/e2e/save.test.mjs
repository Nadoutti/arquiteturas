import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, statSync } from 'node:fs';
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
  await app.type('r'); await app.page.waitForFunction(() => window.arquiteturas.editor.diagram.nodes[0].name === 'fora');
  await app.page.waitForTimeout(700);
  eq(app.read('loja/base'), 'flowchart LR\nfora\n');
});

test('conflito: k mantém o do app', async () => {
  app.write('loja/base', 'flowchart LR\nfora\n');
  await add('x'); await msg('mudou fora');
  await app.type('k'); await status('salvo');
  assert.match(app.read('loja/base'), /"x"/);
});

test('arquivo apagado por fora: k recria', async () => {
  rmSync(join(app.dir, 'loja/base.mmd'));
  await add('x'); await msg('apagado');
  await app.type('k'); await status('salvo');
  assert.ok(app.exists('loja/base'));
});

test('arquivo apagado por fora, sem mudanças: k recria', async () => {
  rmSync(join(app.dir, 'loja/base.mmd'));
  await focus(); await msg('apagado');
  await app.type('k'); await status('salvo');
  eq(app.read('loja/base'), BASE);
});

test('arquivo apagado por fora: r volta ao início', async () => {
  rmSync(join(app.dir, 'loja/base.mmd'));
  await add('x'); await msg('apagado');
  await app.type('r');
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
  await app.type('r'); await app.page.waitForTimeout(700);
  eq(app.read('loja/base'), BASE);
  await seed(); await app.page.reload(); await msg('não salva');
  await app.type('k'); await status('salvo');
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
