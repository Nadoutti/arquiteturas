import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { startApp, closeBrowser } from './helpers.mjs';

const ROOT = new URL('../../', import.meta.url);
let app;
beforeEach(async () => { app = await startApp({ files: { a: 'flowchart LR\na\n' } }); await app.page.goto(app.url); await app.page.waitForSelector('.home.ready'); });
afterEach(() => app.stop());
after(closeBrowser);

const active = () => app.page.evaluate(async () => { await navigator.serviceWorker.ready; });

test('manifest e service worker', async () => {
  const href = await app.page.getAttribute('link[rel=manifest]', 'href');
  const manifest = await (await fetch(new URL(href, app.url))).json();
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) assert.equal((await fetch(new URL(icon.src, app.url))).status, 200);
  await active();
});

test('sem servidor, abre e avisa; quando ele volta, carrega', async () => {
  await active();
  await app.page.reload(); await app.page.waitForSelector('.home.ready');
  await app.down();
  await app.page.reload();
  await app.page.waitForFunction(() => /fora do ar/.test(document.querySelector('#msg')?.textContent));
  await app.up();
  await app.page.waitForSelector('.card');
});

test('a API nunca vai para o cache', async () => {
  await active();
  await app.page.reload(); await app.page.waitForSelector('.home.ready');
  const urls = await app.page.evaluate(async () => {
    const out = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) out.push(r.url);
    return out;
  });
  assert.ok(urls.length > 5);
  assert.deepEqual(urls.filter((u) => u.includes('/api/')), []);
});

test('todos os módulos estão na lista do service worker', () => {
  const sw = readFileSync(new URL('static/sw.js', ROOT), 'utf8');
  for (const f of readdirSync(new URL('static/js', ROOT))) assert.ok(sw.includes(`/js/${f}`), f);
});
