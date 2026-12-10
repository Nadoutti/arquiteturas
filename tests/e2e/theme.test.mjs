import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startApp, closeBrowser } from './helpers.mjs';

let app;
beforeEach(async () => { app = await startApp({ files: { a: 'flowchart LR\na\n' } }); await app.open('a'); });
afterEach(() => app.stop());
after(closeBrowser);

const edit = async (text) => {
  writeFileSync(join(app.dir, 'tema.txt'), text);
  await app.page.evaluate(() => window.dispatchEvent(new Event('focus')));
};
const until = (fn, arg) => app.page.waitForFunction(fn, arg);

test('salvar o tema.txt e voltar ao app muda as cores', async () => {
  await edit('fundo = #fafafa\n');
  await until(() => getComputedStyle(document.body).backgroundColor === 'rgb(250, 250, 250)');
  assert.equal(await app.page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light');
  await edit('');
  await until(() => getComputedStyle(document.body).backgroundColor === 'rgb(22, 22, 29)');
});

test('linha inválida aparece no rodapé, no editor e no início', async () => {
  await edit('fundo = #000\ntexto = azul\n');
  await until(() => /tema.txt.*linha 2/.test(document.querySelector('#msg').textContent));
  await app.page.goto(app.url); await app.page.reload();
  await until(() => /tema.txt.*linha 2/.test(document.querySelector('#msg')?.textContent));
});

test('já abre com o tema', async () => {
  await edit('fundo = #123456\n');
  await app.page.reload();
  await until(() => getComputedStyle(document.body).backgroundColor === 'rgb(18, 52, 86)');
});
