import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, serialize, extractBlocks } from '../../static/js/mermaid.js';
import { emptyDiagram, addNode, connect, makeGroup } from '../../static/js/model.js';

const eq = assert.deepEqual;
const flow = (body, head = 'flowchart LR') => parse(`${head}\n${body}`);
const ok = (body) => { const r = flow(body); eq(r.unknown, []); return r.diagram; };
const edges = (d) => d.edges.map((e) => `${e.from}${e.both ? '<' : ''}${e.dashed ? '.' : '-'}>${e.to}${e.label ? `:${e.label}` : ''}`);
const nodes = (d) => d.nodes.map((n) => [n.id, n.name, n.shape]);
const tree = (d) => [Object.fromEntries(d.groups.map((g) => [g.id, g.parent])), Object.fromEntries(d.nodes.map((n) => [n.id, n.group]))];

const SAMPLES = [
  'flowchart LR\n    site --> api\n    api <--> estoque & pagamentos\n    b[(banco)]\n    estoque -- grava --> b',
  'flowchart TD\nsubgraph nuvem["Nuvem"]\n  api\n  subgraph dados\n    b[(banco)] --> api\n  end\nend\nsite -. futuro .-> nuvem\nfila',
  'graph TB\na{ok?} -->|sim| b(fim)\na -->|não| c\nc --> c',
];

test('ida e volta', () => {
  for (const text of SAMPLES) {
    const once = parse(text);
    eq(once.unknown, []);
    const again = parse(serialize(once.diagram));
    eq(again, { ...once, kind: 'flowchart' });
    assert.equal(serialize(again.diagram), serialize(once.diagram));
  }
});

test('ida e volta de um diagrama montado no app, com grupos', () => {
  const d = emptyDiagram();
  const [a, b, c] = ['a', 'b', 'c'].map((name) => addNode(d, { name }).id);
  makeGroup(d, [a, c], 'g');
  connect(d, a, b, { both: true, dashed: true, label: 'x' });
  const back = parse(serialize(d)).diagram;
  eq(tree(back), tree(d));
  eq(edges(back), edges(d));
});

test('nomes difíceis', () => {
  const names = ['a "b" [c] > d | e', 'linha1\nlinha2', 'end', 'ção', '#quot; #1', 'x --> y', '(p) {q} & %% ;', "it's `ok`", '<b>'];
  const d = emptyDiagram();
  const ids = names.map((name) => addNode(d, { name }).id);
  names.forEach((label) => d.edges.push({ id: 'e' + (d.edges.length + 1), from: ids[0], to: ids[1], both: false, dashed: false, label }));
  makeGroup(d, [ids[2]], names[0]);
  const { diagram, unknown } = parse(serialize(d));
  eq(unknown, []);
  eq(new Set(diagram.nodes.map((n) => n.name)), new Set(names));
  eq(diagram.edges.map((e) => e.label), names);
  eq(diagram.groups.map((g) => g.name), [names[0]]);
});

test('ids preservados', () => {
  const d = ok('pl[Loja] --> post-venda');
  d.nodes[0].name = 'Outra';
  assert.match(serialize(d), /pl\["Outra"\]/);
  assert.match(serialize(d), /pl --> post-venda/);
});

test('direção', () => {
  for (const [head, dir] of [['flowchart', 'TD'], ['flowchart ', 'TD'], ['graph TD', 'TD'], ['flowchart TB', 'TD'], ['graph LR', 'LR'], ['flowchart LR;', 'LR']]) {
    eq([flow('a', head).diagram.dir, flow('a', head).unknown], [dir, []], head);
  }
  eq(flow('a', 'flowchart RL').unknown, [{ line: 1, text: 'flowchart RL' }]);
  eq(flow('a', 'flowchart BT').unknown.length, 1);
});

test('formas', () => {
  eq(nodes(ok('a[x]\nb(x)\nc{x}\nd[(x)]\ne["x (y)"]\nf[("x")]\ng@{ shape: circle, label: "x" }\nh((x))\ni')), [
    ['a', 'x', 'box'], ['b', 'x', 'round'], ['c', 'x', 'diamond'], ['d', 'x', 'db'], ['e', 'x (y)', 'box'],
    ['f', 'x', 'db'], ['g', 'x', 'round'], ['h', 'x', 'round'], ['i', 'i', 'box']]);
  eq(flow('a[[x]]\nb@{ shape: hourglass }\nc:::k').unknown.map((u) => u.line), [2, 3, 4]);
});

test('setas', () => {
  eq(edges(ok('a-->b\nb <--> c\nc -.-> d\nd -->|x y| e\ne -- x --> f\nf--x-->g\ng -. x .-> h\nh <-- x --> i\ni <-.-> j\nj ---> k\nk -->|"p|q"| l')),
    ['a->b', 'b<->c', 'c.>d', 'd->e:x y', 'e->f:x', 'f->g:x', 'g.>h:x', 'h<->i:x', 'i<.>j', 'j->k', 'k->l:p|q']);
  eq(flow('a --- b\na ==> b\na --x b\na --> ').unknown.map((u) => u.line), [2, 3, 4, 5]);
});

test('cadeia com texto', () => {
  eq(edges(ok('A --lê y --> b --y z --> C--w-->D')), ['A->b:lê y', 'b->C:y z', 'C->D:w']);
});

test('e comercial e ponto e vírgula', () => {
  eq(edges(ok('a & b --> c & d')), ['a->c', 'a->d', 'b->c', 'b->d']);
  eq(edges(ok('a --> b; b --> c;')), ['a->b', 'b->c']);
});

test('setas repetidas são preservadas', () => {
  eq(edges(ok('a --> b\nb --> a\na --> b')), ['a->b', 'b->a', 'a->b']);
});

test('subgrupos', () => {
  const d = ok('subgraph n["Minha nuvem"]\n  a\n  subgraph k\n    b\n  end\nend\nsubgraph Com espaço\n c\nend\nx --> k');
  eq(d.groups.map((g) => [g.name, g.parent]), [['Minha nuvem', null], ['k', 'n'], ['Com espaço', null]]);
  eq(edges(d), ['x->k']);
  eq(tree(d)[1], { a: 'n', b: 'k', c: 'com_espaco', x: null });
});

test('bloco citado antes e depois do grupo fica no grupo', () => {
  eq(tree(ok('a --> b\nsubgraph g\n  b\nend\nsubgraph h\n b --> c\nend'))[1], { a: null, b: 'g', c: 'h' });
});

test('id de bloco vira grupo', () => {
  const d = ok('subgraph Casa\n  API --> d\nend\nsubgraph API\n  Porta --> Ms1\nend\nAPI --> s');
  eq(tree(d), [{ Casa: null, API: 'Casa' }, { d: 'Casa', Porta: 'API', Ms1: 'API', s: null }]);
  eq(edges(d), ['API->d', 'Porta->Ms1', 'API->s']);
});

test('o que se perderia aparece como desconhecido', () => {
  eq(flow('subgraph g\n  a\nend\ng --> a').unknown, [{ line: 5, text: 'g --> a' }]);
  eq(flow('a\n%% nota\nclassDef x fill:#fff\nclick a\nstyle a fill:red\nsubgraph g\ndirection TB\nb\nend\nsubgraph v\nend\nend').unknown.map((u) => u.line),
    [3, 4, 5, 6, 8, 11, 13]);
  eq(flow('subgraph g\na').unknown.map((u) => u.line), [2]);
});

test('estado', () => {
  const r = parse('stateDiagram-v2\n    [*] --> Parado\n    Parado --> Andando: anda (já)\n    Andando --> [*]\n    note right of Parado');
  eq([r.kind, r.unknown.map((u) => u.line)], ['state', [5]]);
  eq(nodes(r.diagram), [['inicio', 'início', 'round'], ['Parado', 'Parado', 'round'], ['Andando', 'Andando', 'round'], ['fim', 'fim', 'round']]);
  eq(edges(r.diagram), ['inicio->Parado', 'Parado->Andando:anda (já)', 'Andando->fim']);
});

test('sequência e ER não são suportados', () => {
  assert.equal(parse('sequenceDiagram\n a->>b: oi').kind, 'unsupported');
  assert.equal(parse('erDiagram').kind, 'unsupported');
  assert.equal(parse('texto qualquer').kind, 'unsupported');
});

test('arquivo vazio, BOM e CRLF', () => {
  for (const text of ['', '\n \n', '﻿']) eq(parse(text), { diagram: emptyDiagram(), kind: 'flowchart', unknown: [] });
  eq(parse('﻿' + SAMPLES[0].replace(/\n/g, '\r\n')), parse(SAMPLES[0]));
});

test('blocos do .md', () => {
  const md = '# Doc\n## Um: visão\n```mermaid\n\nflowchart LR\n a --> b\n```\n```bash\n# não é título\n```\n### Dois\n~~~mermaid\nsequenceDiagram\n~~~\n  ```mermaid\n  flowchart\n  a';
  eq(extractBlocks(md, 'x.md').map((b) => [b.title, b.kind]), [['Um: visão', 'flowchart'], ['Dois', 'unsupported'], ['Dois', 'flowchart']]);
  eq(edges(parse(extractBlocks(md, 'x.md')[0].text).diagram), ['a->b']);
  eq(extractBlocks('flowchart\na', 'X.MMD'), [{ title: '', text: 'flowchart\na', kind: 'flowchart' }]);
  eq(extractBlocks('nada', 'x.md'), []);
});

test('seta que o app não tem nunca engole um bloco', () => {
  for (const line of ['a -- sim --- b --> c', 'a --x b --> c', 'a --o b --> c', 'a -. x .- b -.-> c', 'a -- x ==> b --> c']) {
    eq(flow(line).unknown, [{ line: 2, text: line }]);
  }
});
