import test from 'node:test';
import assert from 'node:assert/strict';
import { sections, step, when } from '../../static/js/home.js';

const eq = assert.deepEqual;
const dr = (path, mtime = 0) => ({ path, mtime, hash: path });
const tree = { folders: ['zebra', 'loja', 'loja/interna', 'loja 2'], drawings: [dr('solto'), dr('loja/velho', 1), dr('loja/Réplica', 5), dr('loja/interna/x')] };
const show = (opts = {}) => sections(tree, { filter: '', closed: new Set(), ...opts }).map((s) => [s.folder, s.open, s.drawings.map((d) => d.name)]);

test('ordem: sem pasta, pastas em ordem alfabética, desenhos do mais recente', () => {
  eq(show(), [['', true, ['solto']], ['loja', true, ['Réplica', 'velho']], ['loja/interna', true, ['x']], ['loja 2', true, []], ['zebra', true, []]]);
});

test('fechada', () => eq(show({ closed: new Set(['loja']) })[1], ['loja', false, ['Réplica', 'velho']]));

test('filtro por desenho, sem acento, abre pastas fechadas', () => {
  eq(show({ filter: 'repl', closed: new Set(['loja']) }), [['loja', true, ['Réplica']]]);
});

test('filtro por pasta', () => {
  eq(show({ filter: 'loja' }), [['loja', true, ['Réplica', 'velho']], ['loja/interna', true, ['x']], ['loja 2', true, []]]);
  eq(show({ filter: 'nada' }), []);
});

test('andar', () => {
  const list = sections({ folders: ['a', 'b', 'c'], drawings: ['a/1', 'a/2', 'a/3', 'a/4', 'a/5', 'b/6', 'c/7'].map((p, i) => dr(p, -i)) }, { filter: '', closed: new Set(['b']) });
  const go = (from, dirs) => { let sel = from; for (const d of dirs) sel = step(list, 3, sel, d); return sel.path ?? `[${sel.folder}]`; };
  const title = (folder) => ({ folder, path: null }), at = (path) => ({ folder: path.split('/')[0], path });
  eq(go(title(''), 'j'), '[a]');
  eq(go(title('a'), 'j'), 'a/1');
  eq(go(at('a/1'), 'l'), 'a/2');
  eq(go(at('a/3'), 'l'), 'a/3');
  eq(go(at('a/1'), 'h'), 'a/1');
  eq(go(at('a/3'), 'j'), 'a/5');  // a segunda linha só tem dois
  eq(go(at('a/5'), 'k'), 'a/2');
  eq(go(at('a/5'), 'j'), '[b]');
  eq(go(title('b'), 'j'), '[c]'); // fechada
  eq(go(at('a/1'), 'k'), '[a]');
  eq(go(title('a'), 'l'), 'a/1');
  eq(go(title('b'), 'l'), '[b]');
  eq(go(title('c'), 'k'), '[b]');
  eq(go(at('c/7'), 'jj'), 'c/7');
  eq(go(title('sumiu'), 'j'), '[]');
});

test('data', () => {
  const now = new Date(2026, 11, 10, 15, 0);
  const t = (...a) => new Date(...a).getTime() / 1000;
  eq(when(t(2026, 11, 10, 9, 5), now), 'hoje, 09:05');
  eq(when(t(2026, 11, 9, 23, 59), now), 'ontem');
  eq(when(t(2026, 10, 3), now), '3 nov');
  eq(when(t(2025, 0, 3), now), '3 jan 2025');
});
