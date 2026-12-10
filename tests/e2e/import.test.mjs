import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, closeBrowser } from './helpers.mjs';

const eq = assert.deepEqual;
const MD = `# Loja
## Geral
\`\`\`mermaid

flowchart LR
  site --> api
\`\`\`
## Com nota
\`\`\`mermaid
flowchart LR
  a --> b
  %% lembrar disto
\`\`\`
## Conversa
\`\`\`mermaid
sequenceDiagram
  a->>b: oi
\`\`\`
`;
let app, md;
beforeEach(async () => {
  app = await startApp({ files: { 'loja/x': 'flowchart LR\na\n' } });
  md = join(app.home, 'docs/loja.md');
  mkdirSync(join(app.home, 'docs')); mkdirSync(join(app.home, 'vazia'));
  writeFileSync(md, MD);
  await app.page.goto(app.url); await app.page.waitForSelector('.home.ready');
});
afterEach(async () => { const { errors } = app; await app.stop(); eq(errors, []); });
after(closeBrowser);

const note = (re) => app.page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#import-msg')?.textContent), re);
const path = async (value) => { await app.type('I'); await app.page.fill('#import-path', value); await app.press('Enter'); };

test('caminho com Tab, escolha e importação na pasta atual', async () => {
  await app.type('I');
  eq(await app.page.inputValue('#import-path'), '~/');
  await app.type('do'); await app.press('Tab');
  await app.page.waitForFunction(() => document.querySelector('#import-path').value === '~/docs/');
  await app.press('Tab');
  await app.page.waitForFunction(() => document.querySelector('#import-path').value === '~/docs/loja.md');
  await app.press('Enter');
  await app.page.waitForSelector('.choice');
  const text = await app.text('#import');
  assert.match(text, /loja - Geral/);
  assert.match(text, /%% lembrar disto/);
  assert.match(text, /não suportado/);
  await app.type('j'); await app.press('Space', 'Space');
  await app.press('Enter');
  await app.page.waitForFunction(() => document.querySelectorAll('.card').length === 3);
  assert.match(app.read('loja/loja - Geral'), /site --> api/);
  assert.match(app.read('loja/loja - Com nota'), /a --> b/);
  assert.match(await app.text('#msg'), /2 desenhos importados/);
  eq(readFileSync(md, 'utf8'), MD);
});

test('desmarcar com Espaço', async () => {
  await path('~/docs');
  await app.page.waitForSelector('.choice');
  await app.press('Space', 'Enter');
  await app.page.waitForFunction(() => document.querySelectorAll('.card').length === 2);
  assert.ok(!app.exists('loja/loja - Geral'));
});

test('Esc cancela sem importar e devolve o teclado', async () => {
  await path('~/docs');
  await app.page.waitForSelector('.choice');
  await app.press('Escape');
  eq(await app.page.locator('#import').count(), 0);
  await app.type('k');
  eq(await app.page.evaluate(() => document.querySelector('.current').dataset.at), 'loja/');
});

test('avisos', async () => {
  await path('~/nada.md'); await note('não encontrei');
  await app.page.fill('#import-path', '~/vazia'); await app.press('Enter'); await note('nenhum diagrama');
  await app.page.fill('#import-path', '/etc'); await app.press('Enter'); await note('pasta pessoal');
});
