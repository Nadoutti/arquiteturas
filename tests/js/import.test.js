import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates } from '../../static/js/import.js';

const eq = assert.deepEqual;
const block = (body) => `\`\`\`mermaid\n${body}\n\`\`\`\n`;
const FLOW = block('flowchart LR\na --> b');
const names = (files, existing = []) => candidates(files.map(([path, text]) => ({ path, text })), existing).map((c) => c.name);

test('nome do arquivo e do título', () => {
  eq(names([['/h/docs/loja-1.0.md', `${FLOW}# Visão\n${FLOW}`], ['C:\\docs\\api.mmd', 'flowchart\na']]), ['loja-1.0', 'loja-1.0 - Visão', 'api']);
});

test('nome sempre aceito pelo servidor', () => {
  for (const [title, want] of [['a: b/c "d"?', 'x - a b c d'], ['fim...', 'x - fim'], ['x'.repeat(400), null]]) {
    const [name] = names([['x.md', `# ${title}\n${FLOW}`]]);
    if (want) eq(name, want);
    assert.ok(name.length <= 150 && !/[<>:"/\\|?*]|[. ]$/.test(name));
  }
  eq(names([['con.md', FLOW], ['.oculto.md', FLOW]]), ['con_', 'oculto']);
});

test('nomes repetidos ganham número, sem diferenciar maiúsculas', () => {
  eq(names([['a/x.md', FLOW + FLOW], ['b/X.md', FLOW]], ['x 2']), ['x', 'x 3', 'X 4']);
});

test('o que dá e o que não dá para importar', () => {
  const list = candidates([{ path: 'x.md', text: block('sequenceDiagram\na->>b: x') + block('flowchart\na\n%% nota') + block('stateDiagram-v2\n[*] --> A') }], []);
  eq(list.map((c) => [c.supported, c.unknown.length]), [[false, 1], [true, 1], [true, 0]]);
  eq(list[2].diagram.nodes.map((n) => n.name), ['início', 'A']);
});
