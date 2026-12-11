import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, closeBrowser } from './helpers.mjs';

const eq = assert.deepEqual;
const BASE = 'flowchart LR\nsite --> api\napi --> estoque\napi --> pagamentos\nestoque --> b[(banco)]\n';
let app;

beforeEach(async () => {
  app = await startApp({ files: { base: BASE, vazio: 'flowchart LR\n', grupo: 'flowchart LR\nsubgraph g[Nuvem]\n a\n b\nend\na --> c\n' } });
});
afterEach(async () => { const { errors } = app; await app.stop(); eq(errors, []); });
after(closeBrowser);

async function keys(...list) { // 'abc' digita; 'Enter', 'Escape', 'Tab', 'Control+r' apertam
  for (const k of list) await (/^(Enter|Escape|Tab|Backspace|Control\+.|Arrow\w+)$/.test(k) ? app.press(k) : app.type(k));
  await app.settle();
  return app.state();
}
/** Aperta uma tecla que mostra etiquetas e depois a letra do bloco. */
async function pick(key, name) { await keys(key); const l = await app.label(name); assert.ok(l, `sem etiqueta em ${name}`); return keys(l); }

test('abre com o primeiro bloco selecionado', async () => {
  await app.open('base');
  const s = await app.state();
  eq([s.mode, s.current, s.nodes.length], ['NORMAL', 'site', 5]);
});

test('hjkl e setas', async () => {
  await app.open('base');
  eq((await keys('l')).current, 'api');
  eq((await keys('h')).current, 'site');
  eq((await keys('h')).current, 'site');
  eq((await keys('ArrowRight', 'l', 'l')).current, 'banco');
});

test('f pula para bloco e para grupo', async () => {
  await app.open('grupo');
  eq((await pick('f', 'a')).current, 'a');
  eq((await pick('f', 'Nuvem')).current, 'Nuvem');
  await keys('f', 'Escape');
  eq((await keys('l')).mode, 'NORMAL');
});

test('busca /', async () => {
  await app.open('base');
  await keys('/', 'a');
  eq(await app.label('site'), null);
  const l = await app.label('banco');
  assert.ok(l && !'pgnm'.includes(l.toLowerCase()));
  eq((await keys(l)).current, 'banco');
  eq((await keys('/', 'estx', 'Backspace', 'Enter')).current, 'estoque');
  eq((await keys('/', 'zzz', 'Escape')).current, 'estoque');
  eq((await keys('/', 'Backspace')).current, 'estoque');
  eq((await keys('k', 'o', 'Réplica', 'Enter', '/', 'PAG', 'Enter', '/', 'repl', 'Enter')).current, 'Réplica');
});

test('busca acha grupo', async () => {
  await app.open('grupo');
  eq((await keys('/', 'nuv', 'Enter')).current, 'Nuvem');
});

test('busca no VISUAL soma à seleção', async () => {
  await app.open('base');
  await keys('V', '/', 'api', 'Enter', 'gs', 'loja', 'Enter');
  const d = await app.page.evaluate(() => window.arquiteturas.editor.diagram);
  eq(d.nodes.filter((n) => n.group).map((n) => n.id), ['site', 'api']);
});

test('o, O e a criam blocos', async () => {
  await app.open('vazio');
  await keys('o', 'um', 'Enter', 'o', 'dois', 'Enter', 'O', 'antes', 'Enter', 'a', 'solto', 'Escape');
  const s = await app.state();
  eq([s.nodes, s.edges, s.current, s.mode], [['um', 'dois', 'antes', 'solto'], ['um>dois', 'antes>dois'], 'solto', 'NORMAL']);
});

test('digitação rápida não perde letras', async () => {
  await app.open('vazio');
  await app.page.keyboard.type('oum');
  await app.press('Tab'); await app.type('dois'); await app.press('Tab'); await app.type('tres'); await app.press('Enter');
  await app.settle();
  const s = await app.state();
  eq([s.nodes, s.edges], [['um', 'dois', 'tres'], ['um>dois', 'dois>tres']]);
});

test('INSERT vazio não cria nada', async () => {
  await app.open('base');
  await keys('o', 'Escape', 'o', 'Enter', 'o', 'Tab');
  const s = await app.state();
  eq([s.nodes.length, s.current, s.mode], [5, 'site', 'NORMAL']);
  eq((await keys('u')).nodes.length, 5);
});

test('i renomeia sem mudar o id', async () => {
  await app.open('base');
  await app.press('i', 'End');
  eq((await keys(' novo', 'Enter')).current, 'site novo');
  eq(await app.page.evaluate(() => window.arquiteturas.editor.current), 'site');
  eq((await keys('u')).current, 'site');
});

test('c conecta, x desconecta', async () => {
  await app.open('base');
  eq((await pick('c', 'banco')).edges.at(-1), 'site>banco');
  await keys('x');
  eq((await keys(await app.label('api'))).edges.includes('site>api'), false);
  eq((await keys('x')).edges.includes('site>banco'), false); // só um vizinho: não pergunta
});

test('e escreve na seta, t deixa tracejada', async () => {
  await app.open('base');
  eq((await keys('e', 'lê', 'Enter')).edges[0], 'site>api:lê');
  eq((await keys('t')).edges[0], 'site.>api:lê');
  eq((await keys('t')).edges[0], 'site>api:lê');
});

test('uma seta para os dois lados, ou duas setas', async () => {
  await app.open('base');
  await keys('l');
  eq((await pick('c', 'site')).edges.filter((e) => /site/.test(e)), ['site>api', 'api>site']); // c: duas setas
  eq((await pick('b', 'site')).edges.filter((e) => /site/.test(e)), ['site<>api']);             // b: uma só
  eq((await pick('b', 'site')).edges.filter((e) => /site/.test(e)), ['site>api']);
  await pick('b', 'site');
  eq((await pick('c', 'site')).edges.filter((e) => /site/.test(e)), ['site>api', 'api>site']); // c separa
  eq((await keys('u')).edges.filter((e) => /site/.test(e)), ['site<>api']);
});

test('com duas setas, e escreve na que sai do bloco atual', async () => {
  await app.open('base');
  await keys('l'); await pick('c', 'site');
  await pick('e', 'site'); await keys('volta', 'Enter');
  await keys('h', 'e', 'ida', 'Enter');
  eq((await app.state()).edges.filter((e) => /site/.test(e)), ['site>api:ida', 'api>site:volta']);
  const drawn = await app.page.evaluate(() => [...document.querySelectorAll('.edge')].map((e) => e.getAttribute('d')));
  eq([drawn.length, new Set(drawn).size], [5, 5]);
});

test('s troca a forma', async () => {
  await app.open('base');
  const shapes = [];
  for (let i = 0; i < 4; i++) { await keys('s'); shapes.push(await app.page.evaluate(() => window.arquiteturas.editor.diagram.nodes[0].shape)); }
  eq(shapes, ['db', 'round', 'diamond', 'box']);
});

test('dd, u e Ctrl+r', async () => {
  await app.open('base');
  eq((await keys('l', 'dd')).nodes, ['site', 'estoque', 'pagamentos', 'banco']);
  eq((await keys('u')).edges.length, 4);
  eq((await keys('Control+r')).edges.length, 1);
  eq((await keys('u', 'u', 'u')).nodes.length, 5);
});

test('V e d apagam a seleção; Espaço tira dela', async () => {
  await app.open('base');
  eq((await keys('V', 'l', 'l', ' ', 'd')).nodes, ['estoque', 'pagamentos', 'banco'].filter(Boolean));
});

test('grupos', async () => {
  await app.open('base');
  await keys('V', 'l', 'gs', 'nuvem', 'Enter');
  eq((await app.state()).mode, 'NORMAL');
  eq((await keys('-')).current, 'nuvem');
  eq((await pick('c', 'banco')).edges.at(-1), 'nuvem>banco');
  eq((await keys('i', 'Enter', 'Enter')).current, 'site');
  await keys('-', 'o', 'novo', 'Enter');
  const s = await app.state();
  eq([s.current, s.edges.at(-1)], ['novo', 'nuvem>novo']);
  eq(await app.page.evaluate(() => window.arquiteturas.editor.diagram.nodes.at(-1).group), null);
  await pick('f', 'nuvem');
  const done = await keys('dd');
  eq([done.groups, done.nodes.length, done.edges.some((e) => e.startsWith('nuvem'))], [[], 6, false]);
});

test('o dentro de um grupo fica no grupo; gu desfaz', async () => {
  await app.open('grupo');
  await pick('f', 'a');
  await keys('o', 'x', 'Enter');
  eq(await app.page.evaluate(() => window.arquiteturas.editor.diagram.nodes.at(-1).group), 'g');
  eq((await keys('gu')).groups, []);
});

test('linha rápida', async () => {
  await app.open('vazio');
  await keys(':', 'a > b, (c)', 'Enter', 'b > d', 'Enter');
  eq((await app.state()).mode, 'LINHA');
  await keys('Escape');
  eq((await app.state()).edges, ['a>b', 'a>c', 'b>d']);
  eq((await keys('u')).edges, ['a>b', 'a>c']);
  eq((await keys(':', '> e', 'Enter', 'Enter')).mode, 'NORMAL');
});

test('linha rápida completa com Tab e mostra erros', async () => {
  await app.open('base');
  await keys(':', 'novo > pag', 'Tab');
  eq(await app.page.inputValue('#cmd'), 'novo > pagamentos');
  await keys(' >', 'Enter');
  assert.match(await app.text('#msg'), /falta um bloco/);
  eq((await app.state()).nodes.length, 5);
});

test('gr gira e zoom muda', async () => {
  await app.open('base');
  await keys('gr');
  eq(await app.page.evaluate(() => window.arquiteturas.editor.diagram.dir), 'TD');
  const scale = () => app.page.evaluate(() => document.querySelector('#view').style.transform.match(/scale\((.*)\)/)[1]);
  const before = await scale();
  await keys('zi'); assert.notEqual(await scale(), before);
  await keys('zz'); eq(await scale(), before);
  await keys('zo'); assert.notEqual(await scale(), before);
});

test('yy copia como Mermaid', async () => {
  await app.open('base');
  await keys('yy');
  await app.page.waitForFunction(() => document.querySelector('#msg').textContent.includes('copiado'));
  const text = await app.page.evaluate(() => navigator.clipboard.readText());
  assert.match(text, /^flowchart LR\n/);
  assert.match(text, /site --> api/);
});

test('? mostra os atalhos', async () => {
  await app.open('base');
  await keys('?'); assert.ok(await app.page.isVisible('#help'));
  await keys('Escape'); assert.ok(!await app.page.isVisible('#help'));
});

test('somente leitura', async () => {
  app.write('ruim', `${BASE}%% nota\n`);
  await app.open('ruim');
  assert.match(await app.text('#notice'), /%% nota/);
  await keys('o', 'dd', 'i', 's', 'gr', ':');
  let s = await app.state();
  eq([s.nodes.length, s.mode, s.current], [5, 'NORMAL', 'site']);
  s = await keys('l');
  eq(s.current, 'api');
  eq((await keys('/', 'banco', 'Enter')).current, 'banco');
  await keys('yy');
  await app.page.waitForFunction(() => document.querySelector('#msg').textContent.includes('copiado'));
  assert.match(await app.page.evaluate(() => navigator.clipboard.readText()), /%% nota/);
});

test('nome com HTML aparece como texto', async () => {
  app.write('html', 'flowchart LR\na["<img src=x onerror=alert(1)>"]\n');
  await app.open('html');
  eq(await app.page.locator('img').count(), 0);
});

test('50 blocos: menos de 200 ms da tecla à tela', async () => {
  app.write('grande', `flowchart LR\n${Array.from({ length: 49 }, (_, i) => `n${Math.floor(i / 3)} --> n${i + 1}`).join('\n')}`);
  await app.open('grande');
  await keys('s', 's');
  const ms = await app.page.evaluate(async () => {
    const start = performance.now();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'G', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }));
    while (!window.arquiteturas.editor.settled) await new Promise((r) => setTimeout(r, 1));
    return performance.now() - start;
  });
  assert.ok(ms < 200, `${ms} ms`);
});
