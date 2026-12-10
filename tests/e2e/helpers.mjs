import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const CHROMIUM = [process.env.CHROMIUM, '/usr/bin/chromium', '/usr/bin/google-chrome-stable'].find((p) => p && existsSync(p));
let browser;

const freePort = () => new Promise((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
});

/** Sobe o servidor com pastas temporárias e abre uma página. files: { 'loja/api': texto do .mmd } */
export async function startApp({ files = {} } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'arq-'));
  const dir = join(tmp, 'desenhos'), home = join(tmp, 'home');
  mkdirSync(dir); mkdirSync(home);
  const file = (path) => join(dir, `${path}.mmd`);
  const write = (path, text) => { mkdirSync(dirname(file(path)), { recursive: true }); writeFileSync(file(path), text); };
  Object.entries(files).forEach(([path, text]) => write(path, text));
  const port = await freePort(), url = `http://127.0.0.1:${port}/`;
  let proc;
  const up = async () => {
    proc = spawn('python3', [join(ROOT, 'server.py')], { stdio: 'ignore', env: { ...process.env, HOME: home,
      ARQUITETURAS_PORT: port, ARQUITETURAS_DIR: dir, ARQUITETURAS_DATA_DIR: join(tmp, 'cache') } });
    for (let i = 0; i < 100; i++) {
      if (await fetch(`${url}api/theme`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('servidor não subiu');
  };
  const down = () => new Promise((done) => { proc.once('exit', done); proc.kill(); });
  await up();
  browser ??= await chromium.launch({ executablePath: CHROMIUM });
  const context = await browser.newContext({ viewport: { width: 1280, height: 760 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const app = {
    page, context, dir, home, url, errors, write, up, down,
    read: (path) => readFileSync(file(path), 'utf8'),
    exists: (path) => existsSync(file(path)),
    type: (text) => page.keyboard.type(text),
    press: async (...keys) => { for (const k of keys) await page.keyboard.press(k); },
    async open(path) { await page.goto(`${url}#/d/${path}`); await page.waitForFunction(() => window.arquiteturas?.editor?.settled); },
    settle: () => page.waitForFunction(() => window.arquiteturas?.editor?.settled),
    /** Estado do editor em forma curta. */
    state: () => page.evaluate(() => {
      const { diagram: d, current, mode } = window.arquiteturas.editor;
      const name = (id) => [...d.nodes, ...d.groups].find((x) => x.id === id)?.name ?? null;
      return { mode, current: name(current), nodes: d.nodes.map((n) => n.name), groups: d.groups.map((g) => g.name),
        edges: d.edges.map((e) => `${name(e.from)}${e.both ? '<' : ''}${e.dashed ? '.' : ''}>${name(e.to)}${e.label ? `:${e.label}` : ''}`) };
    }),
    /** Letra mostrada em cima de um bloco. */
    label: (name) => page.evaluate((n) => [...document.querySelectorAll('[data-name]')].find((x) => x.dataset.name === n)?.querySelector('.tag')?.textContent ?? null, name),
    text: (sel) => page.locator(sel).innerText(),
    async stop() { await context.close(); await down(); rmSync(tmp, { recursive: true, force: true }); },
  };
  return app;
}

export async function closeBrowser() { await browser?.close(); browser = null; }
