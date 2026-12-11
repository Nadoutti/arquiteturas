import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../static/js/model.js';

const eq = assert.deepEqual;
/** Diagrama com blocos soltos; devolve também os ids na ordem. */
function make(...names) {
  const d = m.emptyDiagram();
  return [d, ...names.map((name) => m.addNode(d, { name }).id)];
}

test('id de nome com acento', () => {
  const d = m.emptyDiagram();
  eq(['Réplica 1', 'réplica 1', 'end', '3D', '日本'].map((name) => m.addNode(d, { name }).id),
    ['replica_1', 'replica_1_2', 'n_end', 'n_3d', 'n']);
});

test('seta repetida não duplica', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, a, b); m.connect(d, a, b, { label: 'x' });
  eq(d.edges.map((e) => e.label), ['x']);
});

const arrows = (d) => d.edges.map((e) => `${e.from}${e.both ? '<' : ''}>${e.to}${e.label ? `:${e.label}` : ''}`);

test('seta no sentido contrário é outra seta', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, a, b); m.connect(d, b, a); m.connect(d, b, a);
  eq(arrows(d), ['a>b', 'b>a']);
});

test('ida e volta aproveita as setas que existem', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, b, a);
  m.connect(d, a, b, { both: true });
  eq(arrows(d), ['b<>a']);
  m.connect(d, a, b); // já está dito
  eq(arrows(d), ['b<>a']);
});

test('ida e volta junta duas setas sem texto', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, a, b); m.connect(d, b, a);
  m.connect(d, a, b, { both: true });
  eq(arrows(d), ['a<>b']);
});

test('ida e volta não apaga o texto de outra seta', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, a, b); m.connect(d, b, a, { label: 'x' });
  m.connect(d, a, b, { both: true });
  eq(arrows(d), ['a<>b', 'b>a:x']);
});

test('alternar ida e volta', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, a, b, { label: 'pede' });
  m.toggleTwoWay(d, b, a); eq(arrows(d), ['a<>b:pede']);
  m.toggleTwoWay(d, a, b); eq(arrows(d), ['a>b:pede']);
  m.connect(d, b, a, { label: 'responde' });
  m.toggleTwoWay(d, b, a); eq(arrows(d), ['a<>b:pede / responde']);
});

test('separar uma seta de ida e volta em duas', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, a, b, { both: true, dashed: true, label: 'x' });
  m.connectOneWay(d, b, a);
  eq(arrows(d), ['a>b:x', 'b>a']);
  eq(d.edges.map((e) => e.dashed), [true, true]);
  m.connectOneWay(d, b, a);
  eq(d.edges.length, 2);
});

test('com texto não vira ida e volta', () => {
  const [d, a, b] = make('a', 'b');
  m.connect(d, a, b, { label: 'x' }); m.connect(d, b, a);
  eq(d.edges.map((e) => e.both), [false, false]);
});

test('laço', () => {
  const [d, a] = make('a');
  m.connect(d, a, a); m.connect(d, a, a);
  eq(d.edges.map((e) => e.both), [false]);
});

test('grupo não liga ao que contém', () => {
  const [d, a, b] = make('a', 'b');
  const inner = m.makeGroup(d, [a], 'dentro'), outer = m.makeGroup(d, [a, b], 'fora');
  assert.equal(m.connect(d, outer.id, a), null);
  assert.equal(m.connect(d, inner.id, outer.id), null);
  assert.ok(m.connect(d, inner.id, b));
  assert.equal(d.edges.length, 1);
});

test('apagar leva setas e indica o próximo', () => {
  const [d, a, b, c] = make('a', 'b', 'c');
  m.connect(d, a, b); m.connect(d, b, c);
  assert.equal(m.removeNodes(d, [b]), a);
  eq([d.nodes.map((n) => n.id), d.edges], [[a, c], []]);
  m.removeNodes(d, [a]);
  assert.equal(m.removeNodes(d, [c]), null);
});

test('grupo vazio some com suas setas', () => {
  const [d, a, b] = make('a', 'b');
  const g = m.makeGroup(d, [a], 'g');
  m.connect(d, g.id, b);
  m.removeNodes(d, [a]);
  eq([d.groups, d.edges], [[], []]);
});

test('agrupar embrulha grupo inteiro', () => {
  const [d, a, b, c] = make('a', 'b', 'c');
  const g = m.makeGroup(d, [a, b], 'g'), novo = m.makeGroup(d, [a, b, c], 'novo');
  eq([g.parent, novo.parent, d.nodes.map((n) => n.group)], [novo.id, null, [g.id, g.id, novo.id]]);
  eq(m.ancestors(d, a), [novo.id, g.id]);
  eq(m.leaves(d, novo.id), [a, b, c]);
});

test('agrupar todos os blocos de um grupo o embrulha', () => {
  const [d, a, b] = make('a', 'b');
  const g = m.makeGroup(d, [a, b], 'g'), novo = m.makeGroup(d, [a, b], 'novo');
  eq([g.parent, novo.parent], [novo.id, null]);
});

test('agrupar parte cria subgrupo', () => {
  const [d, a, b] = make('a', 'b');
  const g = m.makeGroup(d, [a, b], 'g'), novo = m.makeGroup(d, [a], 'novo');
  eq([novo.parent, d.nodes.map((n) => n.group)], [g.id, [novo.id, g.id]]);
});

test('removeGroup sobe os filhos e tira as setas do grupo', () => {
  const [d, a, b, c] = make('a', 'b', 'c');
  const inner = m.makeGroup(d, [a], 'i'), mid = m.makeGroup(d, [a, b], 'm'), out = m.makeGroup(d, [a, b, c], 'o');
  const [x] = [m.addNode(d, { name: 'x' }).id];
  m.connect(d, x, mid.id); m.connect(d, a, b);
  m.removeGroup(d, mid.id);
  eq([inner.parent, d.nodes[1].group, d.edges.length], [out.id, out.id, 1]);
});

test('nome repetido usa order; bloco vem antes de grupo', () => {
  const [d, a, b, c] = make('db', 'DB', 'c');
  const g = m.makeGroup(d, [c], 'Nuvem');
  assert.equal(m.findByName(d, 'Db', [b, a]), b);
  assert.equal(m.findByName(d, 'db', []), a);
  assert.equal(m.findByName(d, 'nuvem', []), g.id);
  assert.equal(m.findByName(d, 'nada', []), null);
});

test('vizinhos, setas entre dois e desconectar', () => {
  const [d, a, b, c] = make('a', 'b', 'c');
  m.connect(d, a, b, { label: '1' }); m.connect(d, b, a); m.connect(d, c, a);
  eq(m.neighbors(d, a), [b, c]);
  assert.equal(m.edgesBetween(d, b, a).length, 2);
  m.disconnect(d, b, a);
  eq(m.neighbors(d, a), [c]);
});

test('desfazer e refazer', () => {
  const h = new m.History();
  assert.equal(h.undo({ v: 0 }), null);
  h.push({ v: 0 }); h.push({ v: 1 });
  eq(h.undo({ v: 2 }), { v: 1 });
  eq(h.undo({ v: 1 }), { v: 0 });
  eq(h.redo({ v: 0 }), { v: 1 });
  h.push({ v: 1 });
  assert.equal(h.redo({ v: 9 }), null);
});

test('o histórico guarda cópias', () => {
  const h = new m.History(), s = { v: [0] };
  h.push(s); s.v.push(1);
  eq(h.undo(s), { v: [0] });
});
