import test from 'node:test';
import assert from 'node:assert/strict';
import { nearest, byDistance, hintLabels, flash } from '../../static/js/nav.js';

const eq = assert.deepEqual;
const at = (x, y) => ({ x, y, w: 100, h: 40 });

test('vizinho', () => {
  const pos = { a: at(0, 0), b: at(200, 0), c: at(0, 100), d: at(200, 100) };
  eq(['h', 'j', 'k', 'l'].map((dir) => nearest(pos, 'a', dir)), [null, 'c', null, 'b']);
  eq(['h', 'j', 'k', 'l'].map((dir) => nearest(pos, 'd', dir)), ['c', null, 'b', null]);
});

test('vizinho prefere o alinhado ao diagonal mais perto', () => {
  eq(nearest({ a: at(0, 0), alinhado: at(300, 0), diagonal: at(120, 150) }, 'a', 'l'), 'alinhado');
});

test('vizinho alcança um diagonal quando é o único', () => {
  eq(nearest({ a: at(0, 0), b: at(30, 400) }, 'a', 'l'), 'b');
});

test('por distância', () => {
  eq(byDistance({ a: at(0, 0), longe: at(900, 0), perto: at(150, 0) }, 'a'), ['a', 'perto', 'longe']);
  eq(byDistance({ b: at(0, 0), a: at(9, 9) }, null), ['b', 'a']);
});

test('30 etiquetas', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `n${i}`);
  const all = [...hintLabels(ids).values()];
  assert.ok(all.every((l) => l.length === 2) && new Set(all).size === 30);
  eq(hintLabels(['x']).get('x').length, 1);
});

test('etiqueta nunca continua a busca', () => {
  const items = ['inference', 'infra', 'Info'].map((name, i) => ({ id: `n${i}`, name }));
  const f = flash(items, 'inf', null);
  eq(f.order, ['n0', 'n1', 'n2']);
  eq([...f.labels.values()].filter((l) => 'ero'.includes(l.toLowerCase())), []);
  assert.equal(f.labels.size, 3);
});

test('busca ignora acento e caixa, e diz onde achou', () => {
  eq([...flash([{ id: 'a', name: 'A Réplica' }], 'REPLI', null).hits], [['a', 2]]);
});

test('o atual aparece mas não recebe etiqueta', () => {
  const f = flash([{ id: 'a', name: 'api' }, { id: 'b', name: 'app' }], 'ap', 'a');
  eq([[...f.hits.keys()], f.order, [...f.labels.keys()]], [['a', 'b'], ['b'], ['b']]);
});

test('busca vazia não acha nada', () => {
  eq(flash([{ id: 'a', name: 'api' }], '', null).hits.size, 0);
});
