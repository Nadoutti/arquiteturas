import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from '../../static/js/mermaid.js';
import { layout } from '../../static/js/layout.js';

// o ELK é um script comum, e não um módulo
const elk = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../../static/vendor/elkjs/elk.bundled.js', import.meta.url), 'utf8'))(elk, elk.exports);
globalThis.ELK = elk.exports;
const measure = (text) => ({ w: text.length * 8, h: text.split('\n').length * 19 });
const run = (text) => layout(parse(text).diagram, measure);
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

test('grupo contém os filhos, em qualquer nível', async () => {
  const { pos } = await run('flowchart LR\nsubgraph g\n a\n subgraph k\n b\n end\nend\na --> c --> b');
  assert.ok(inside(pos.a, pos.g) && inside(pos.k, pos.g) && inside(pos.b, pos.k) && !inside(pos.c, pos.g));
});

test('seta para grupo', async () => {
  const { edges } = await run('flowchart LR\nsubgraph g\n a\nend\nx -->|oi| g\ng --> y');
  assert.deepEqual(edges.map((e) => e.points.length >= 2), [true, true]);
  assert.ok(edges[0].label.x > 0 && edges[1].label === null);
});

test('direção', async () => {
  const lr = await run('flowchart LR\na --> b'), td = await run('flowchart TD\na --> b');
  assert.ok(lr.pos.b.x > lr.pos.a.x && td.pos.b.y > td.pos.a.y);
});

test('bloco cresce com o nome', async () => {
  const { pos } = await run('flowchart LR\na["um<br/>dois<br/>tres"]\nb["nome bem comprido mesmo assim"]\nc');
  assert.ok(pos.a.h > pos.c.h && pos.b.w > pos.c.w);
});

test('a segunda seta, de volta, não muda os blocos de lugar', async () => {
  const before = await run('flowchart LR\nsite --> api\napi --> estoque\napi --> pagamentos');
  const { pos, edges } = await run('flowchart LR\nsite --> api\napi --> estoque\napi --> pagamentos\napi -->|volta| site');
  const order = (p) => Object.keys(p).sort((a, b) => p[a].x - p[b].x || p[a].y - p[b].y);
  assert.deepEqual(order(pos), order(before.pos));
  const back = edges.find((e) => e.id === 'e4').points; // sai da api e chega no site
  assert.ok(Math.abs(back[0].x - pos.api.x) < 2 && Math.abs(back.at(-1).x - (pos.site.x + pos.site.w)) < 2);
});

test('vazio', async () => {
  assert.deepEqual((await run('')).pos, {});
});

test('50 blocos em menos de 200 ms', async () => {
  const text = `flowchart LR\n${Array.from({ length: 49 }, (_, i) => `n${Math.floor(i / 3)} --> n${i + 1}`).join('\n')}`;
  for (let i = 0; i < 5; i++) await run(text);
  const start = performance.now();
  await run(text);
  assert.ok(performance.now() - start < 200);
});
