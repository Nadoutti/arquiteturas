import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, closeBrowser } from './helpers.mjs';

const eq = assert.deepEqual;
const D = 'flowchart LR\na --> b\n';
let app;
async function start(files) { app = await startApp({ files }); await home(); }
async function home() { await app.page.goto(app.url); await app.page.waitForSelector('.home.ready'); }
beforeEach(() => { app = null; });
afterEach(async () => { const { errors } = app; await app.stop(); eq(errors, []); });
after(closeBrowser);

const current = async () => app.page.evaluate(() => document.querySelector('.current')?.dataset.at);
const cards = () => app.page.$$eval('.card', (l) => l.map((x) => x.dataset.at));
const msg = (re) => app.page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#msg').textContent), re);
const at = (value) => app.page.waitForFunction((v) => document.querySelector('.current')?.dataset.at === v, value);
const editor = (path) => app.page.waitForFunction((p) => window.arquiteturas.editor?.settled && document.querySelector('#title')?.textContent === p, path);

test('primeira vez: cria um desenho e abre', async () => {
  await start({});
  assert.match(await app.text('.home'), /Nenhum desenho/);
  await app.type('adeploy');
  eq(existsSync(join(app.dir, 'deploy.mmd')), false);
  await app.press('Enter'); await editor('deploy');
  eq(app.read('deploy'), 'flowchart LR\n');
});

test('mostra tudo, anda e abre', async () => {
  await start({ solto: D, 'loja/api': D, 'loja/interna/x': D });
  eq(await cards(), ['solto', 'loja/api', 'loja/interna/x']);
  await app.type('j'); await at('loja/');
  await app.type('j'); await at('loja/api');
  await app.press('Enter'); await editor('loja/api');
});

test('volta para o mesmo lugar, com as seções fechadas', async () => {
  await start({ solto: D, 'loja/api': D, 'z/q': D });
  await app.type('jza');
  eq(await cards(), ['solto', 'z/q']);
  await app.type('jj'); await at('z/q');
  await app.press('Enter'); await editor('z/q');
  await app.type(' ff'); await app.page.waitForSelector('.home.ready');
  eq([await current(), await cards()], ['z/q', ['solto', 'z/q']]);
  await app.type('kk'); await at('loja/');
  await app.press('Enter');
  eq((await cards()).length, 3);
});

test('pastas: criar dentro de outra e desenhar nela', async () => {
  await start({});
  await app.type('Aloja'); await app.press('Enter'); await at('loja/');
  await app.type('Ainterna'); await app.press('Enter'); await at('loja/interna/');
  await app.type('ax'); await app.press('Enter'); await editor('loja/interna/x');
});

test('nome inválido ou repetido avisa e mantém o texto', async () => {
  await start({ deploy: D });
  await app.type('aa:b'); await app.press('Enter'); await msg('inválido');
  eq(await app.page.inputValue('#cmd'), 'a:b');
  await app.page.fill('#cmd', 'Deploy'); await app.press('Enter'); await msg('já existe');
  await app.press('Escape');
  eq(await cards(), ['deploy']);
});

test('renomear desenho e pasta', async () => {
  await start({ 'loja/api': D });
  await app.type('jjr'); eq(await app.page.inputValue('#cmd'), 'api');
  await app.page.fill('#cmd', 'novo'); await app.press('Enter'); await at('loja/novo');
  await app.type('kr'); await app.page.fill('#cmd', 'Loja'); await app.press('Enter'); await at('Loja/');
  await app.type('j'); await app.press('Enter'); await editor('Loja/novo');
});

test('mover desenho e pasta', async () => {
  await start({ solto: D, 'loja/api': D, 'arq/x': D });
  await app.page.waitForFunction(() => document.querySelector('.current')?.dataset.at === 'solto');
  await app.type('m');
  await app.type(await app.page.$eval('[data-at="loja/"] .letter', (x) => x.textContent));
  await at('loja/solto');
  assert.ok(app.exists('loja/solto'));
  await app.type('kkk'); await at('arq/');
  await app.type('m');
  eq(await app.page.locator('[data-at="arq/"] .letter').count(), 0);
  await app.type(await app.page.$eval('[data-at="loja/"] .letter', (x) => x.textContent));
  await at('loja/arq/');
  assert.ok(app.exists('loja/arq/x'));
});

test('mover para onde já existe avisa', async () => {
  await start({ x: D, 'loja/x': D });
  await app.type('m');
  await app.type(await app.page.$eval('[data-at="loja/"] .letter', (x) => x.textContent));
  await msg('já existe');
  assert.ok(app.exists('x'));
});

test('apagar desenho e pasta', async () => {
  await start({ x: D, 'loja/a': D, 'loja/b/c': D });
  await app.type('d'); await msg('apagar "x"'); await app.type('n');
  assert.ok(app.exists('x'));
  await app.type('dy'); await app.page.waitForFunction(() => document.querySelectorAll('.card').length === 2);
  await app.type('j'); await at('loja/');
  await app.type('d'); await msg('2 desenhos'); await app.type('y');
  await app.page.waitForFunction(() => document.querySelectorAll('.card').length === 0);
  eq(readdirSync(join(app.dir, '.lixeira')).length, 2);
});

test('filtrar', async () => {
  await start({ x: D, 'loja/api': D, 'loja/banco': D });
  await app.type('/API');
  eq(await cards(), ['loja/api']);
  await app.press('Enter'); await at('loja/api');
  await app.press('Escape');
  eq((await cards()).length, 3);
  eq(await current(), 'loja/api');
});

test('miniaturas, inclusive com arquivo ilegível na pasta', async () => {
  await start({ a: D, b: 'sequenceDiagram\na->>b: x\n' });
  writeFileSync(join(app.dir, 'ruim.mmd'), Buffer.from([0xff, 0xfe, 0]));
  await app.page.reload();
  await app.page.waitForFunction(() => document.querySelectorAll('.card').length === 3 && document.querySelectorAll('.card svg').length === 1);
  eq(await app.page.locator('[data-at="a"] svg .box').count(), 2);
});

test('desenhos iguais têm cada um sua miniatura', async () => {
  await start({ a: D, b: D });
  await app.page.waitForFunction(() => document.querySelectorAll('.card svg').length === 2);
});

test('miniatura fica em cache e muda com o arquivo', async () => {
  await start({ a: D });
  await app.page.waitForSelector('.card svg');
  await app.page.waitForTimeout(200);
  const seen = [];
  app.page.on('request', (r) => seen.push(`${r.method()} ${new URL(r.url()).pathname}`));
  await app.page.reload(); await app.page.waitForSelector('.card svg');
  eq(seen.filter((r) => /drawing|PUT/.test(r)), []);
  app.write('a', 'flowchart LR\na --> b --> c\n');
  await app.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await app.page.waitForFunction(() => document.querySelectorAll('.card svg .box').length === 3);
});

test('sem cliques: ajuda e tecla fora de lugar', async () => {
  await start({ a: D });
  await app.type('?'); assert.ok(await app.page.isVisible('#help')); await app.press('Escape');
  await app.type('kkkhjjjlx');
  eq(await current(), 'a');
});

test('arquivo que não abre volta para o início com aviso', async () => {
  await start({});
  writeFileSync(join(app.dir, 'ruim.mmd'), Buffer.from([0xff, 0xfe, 0]));
  await app.page.goto(`${app.url}#/d/ruim`);
  await app.page.waitForFunction(() => location.hash === '#/');
  await msg('não consegui abrir');
});
