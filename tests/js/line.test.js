import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, applyLine, complete } from '../../static/js/line.js';
import { emptyDiagram, addNode, makeGroup, findNode } from '../../static/js/model.js';

const eq = assert.deepEqual;
/** Aplica linhas num diagrama vazio. */
function run(...texts) {
  const d = emptyDiagram();
  let current = null;
  for (const text of texts) current = applyLine(d, parseLine(text, current !== null), { current, order: [] });
  return { d, current, edges: d.edges.map((e) => `${e.from}${e.both ? '<' : ''}>${e.to}${e.label ? `:${e.label}` : ''}`) };
}

test('cadeia', () => {
  const r = run('web > api <> redis, (postgres) : lê');
  eq(r.edges, ['web>api:lê', 'api<>redis:lê', 'api<>postgres:lê']);
  eq(r.d.nodes.map((n) => n.shape), ['box', 'box', 'box', 'db']);
  eq(r.current, 'redis');
});

test('inversa', () => eq(run('a < b').edges, ['b>a']));

test('parte do bloco atual', () => {
  eq(run('web', '> fila').edges, ['web>fila']);
  eq(run('web', '< fila').edges, ['fila>web']);
  eq(parseLine('> fila', false), { error: 'falta um bloco no começo' });
});

test('faltando um bloco', () => {
  for (const text of ['a > ', 'a > > b', 'a >']) eq(parseLine(text, true), { error: 'falta um bloco depois de ">"' });
  eq(parseLine('a <> ', true), { error: 'falta um bloco depois de "<>"' });
});

test('aceita a escrita do Mermaid', () => {
  eq(run('a --> b & c').edges, run('a > b, c').edges);
  eq(run('a <--> b').edges, ['a<>b']);
});

test('nomes com hífen, dois-pontos colados e e-comercial colado', () => {
  eq(run('post-inference > http://x > P&D').d.nodes.map((n) => n.name), ['post-inference', 'http://x', 'P&D']);
});

test('comandos do nvim não criam blocos', () => {
  eq(['w', 'q', 'wq', 'x', ' w '].map((t) => parseLine(t, true)),
    ['w', 'q', 'q', 'q', 'w'].map((command) => ({ command })));
  eq(run('w > x').edges, ['w>x']);
});

test('só nomes', () => eq(run('a, b').d.nodes.length, 2));

test('reusa blocos e grupos, sem diferenciar maiúsculas', () => {
  const r = run('api', 'API > b');
  eq(r.d.nodes.map((n) => n.name), ['api', 'b']);
  const g = makeGroup(r.d, ['api'], 'Nuvem');
  applyLine(r.d, parseLine('nuvem > b', true), { current: 'b', order: [] });
  eq(r.d.edges.at(-1).from, g.id);
});

test('nome repetido vale o mais próximo', () => {
  const d = emptyDiagram();
  const [a, b] = [addNode(d, { name: 'db' }), addNode(d, { name: 'db' })];
  eq(applyLine(d, parseLine('db', true), { current: a.id, order: [b.id, a.id] }), b.id);
});

test('parênteses transformam em banco um bloco que já existe', () => {
  const r = run('pg', '(pg)');
  eq([r.d.nodes.length, findNode(r.d, 'pg').shape], [1, 'db']);
});

test('ligar um grupo ao que está dentro dele é ignorado', () => {
  const r = run('a, b');
  makeGroup(r.d, ['a'], 'g');
  applyLine(r.d, parseLine('g > a', true), { current: 'a', order: [] });
  eq(r.d.edges, []);
});

test('completa nomes', () => {
  const names = ['API', 'Réplica', 'Postgres', 'Outro po'];
  eq(complete('web > po', names), { prefix: 'web > ', options: ['Postgres', 'Outro po'] });
  eq(complete('a, (rep', names), { prefix: 'a, (', options: ['Réplica'] });
  eq(complete('', names), { prefix: '', options: names });
  eq(complete('zzz', names).options, []);
});
