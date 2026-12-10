// Texto Mermaid ⇄ diagrama. Sem tela.
import { addEdge, ancestors, emptyDiagram, entity, findGroup, findNode, newId } from './model.js';

const SHAPES = [ // [abre, fecha, forma]; os mais longos primeiro. null = o app não tem essa forma
  ['[[', ']]', null], ['[/', ']', null], ['[\\', ']', null], ['{{', '}}', null], ['(((', ')))', null],
  ['[(', ')]', 'db'], ['((', '))', 'round'], ['([', '])', 'round'],
  ['[', ']', 'box'], ['(', ')', 'round'], ['{', '}', 'diamond'],
];
const NAMED_SHAPES = {
  rect: 'box', proc: 'box', process: 'box', rounded: 'round', event: 'round', circle: 'round', circ: 'round',
  stadium: 'round', pill: 'round', diamond: 'diamond', diam: 'diamond', decision: 'diamond',
  cyl: 'db', cylinder: 'db', db: 'db', database: 'db',
};

const encode = (s) => s.replace(/#(?=\w+;)/g, '#35;').replace(/"/g, '#quot;').replace(/<br\s*\/?>/gi, '#lt;br>').replace(/\n/g, '<br/>');
const decode = (s) => s.replace(/<br\s*\/?>/gi, '\n').replace(/#(quot|lt|35);/g, (_, k) => ({ quot: '"', lt: '<', 35: '#' })[k]);
const label = (s) => { const t = s.trim(); return decode(/^".*"$/s.test(t) ? t.slice(1, -1) : t); };

const lines = (text) => text.replace(/^﻿/, '').split(/\r\n|\r|\n/);

/** Lê uma linha da esquerda para a direita. */
class Scanner {
  constructor(text) { this.text = text; this.at = 0; }
  get rest() { return this.text.slice(this.at); }
  get done() { return this.at >= this.text.length; }
  take(re) { // re começa com ^
    const m = this.rest.match(re);
    if (m) this.at += m[0].length;
    return m;
  }
  until(closer) { // texto, com ou sem aspas, até closer
    const quoted = this.take(/^\s*"([^"]*)"\s*/);
    if (quoted) return this.rest.startsWith(closer) ? (this.at += closer.length, decode(quoted[1])) : null;
    const end = this.rest.indexOf(closer);
    if (end < 0) return null;
    const text = this.rest.slice(0, end);
    this.at += end + closer.length;
    return label(text);
  }
}

/** bloco: id, com forma e nome opcionais. null se não der para entender. */
function scanRef(s) {
  const id = s.take(/^\s*([\p{L}\p{N}_]+(?:[-./](?=[\p{L}\p{N}_])[\p{L}\p{N}_]+)*)/u)?.[1];
  if (!id) return null;
  const props = s.take(/^@\{([^}]*)\}/);
  if (props) {
    const ref = { id };
    for (const [, key, quoted, plain] of props[1].matchAll(/(\w+)\s*:\s*(?:"([^"]*)"|([^,]*))/g)) {
      const value = quoted ?? plain.trim();
      if (key === 'label') ref.name = decode(value);
      else if (key === 'shape' && NAMED_SHAPES[value]) ref.shape = NAMED_SHAPES[value];
      else return null;
    }
    return ref;
  }
  const form = SHAPES.find(([open]) => s.rest.startsWith(open));
  if (form) {
    const [open, close, shape] = form;
    if (!shape) return null;
    s.at += open.length;
    const name = s.until(close);
    return name === null ? null : { id, shape, name };
  }
  return { id };
}

function scanRefs(s) {
  const refs = [];
  do {
    const ref = scanRef(s);
    if (!ref) return null;
    refs.push(ref);
  } while (s.take(/^\s*&/));
  return refs;
}

/** O texto parece conter outra seta? Então é uma ligação que o app não tem. */
const hidesLink = (text) => !text.startsWith('"') && /--|==|-\.|\.-|~~~/.test(text);

function scanArrow(s) {
  s.take(/^\s+/);
  const plain = s.take(/^(<)?(--+>|-\.+->)/);
  if (plain) {
    const text = s.take(/^\s*\|\s*"([^"]*)"\s*\|/) || s.take(/^\s*\|([^|]*)\|/);
    return { both: !!plain[1], dashed: plain[2][1] === '.', label: text ? label(text[1]) : '' };
  }
  const solid = s.take(/^(<)?--(?![->])\s*("[^"]*"|.+?)\s*--+>/);
  if (solid && (hidesLink(solid[2]) || /^(<)?--[xo]\s/.test(solid[0]))) return null;
  if (solid) return { both: !!solid[1], dashed: false, label: label(solid[2]) };
  const dotted = s.take(/^(<)?-\.(?![-.])\s*("[^"]*"|.+?)\s*\.-+>/);
  if (dotted && hidesLink(dotted[2])) return null;
  if (dotted) return { both: !!dotted[1], dashed: true, label: label(dotted[2]) };
  return null;
}

/** refs (seta refs)* → { lists, arrows } ou null */
function scanChain(text) {
  const s = new Scanner(text), lists = [scanRefs(s)], arrows = [];
  if (!lists[0]) return null;
  while (s.take(/^\s*$/) === null) {
    const arrow = scanArrow(s), refs = arrow && scanRefs(s);
    if (!refs) return null;
    arrows.push(arrow);
    lists.push(refs);
  }
  return { lists, arrows };
}

/** Separa por ; fora de aspas, sem confundir com #quot; */
function statements(text) {
  const out = [''];
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    if (c === ';' && !quoted && !/#\w+$/.test(out.at(-1))) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

function parseFlow(rows, d, unknown) {
  const stack = [], pending = [], opened = new Map();
  const current = () => stack.at(-1)?.id ?? null;

  function mention({ id, name, shape }) {
    const group = findGroup(d, id);
    if (group) {
      if (name) group.name = name;
      const inside = current();
      if (inside && inside !== id && !group.parent && !ancestors(d, inside).includes(id)) group.parent = inside;
      return;
    }
    let node = findNode(d, id);
    if (!node) d.nodes.push(node = { id, name: id, shape: 'box', group: null });
    if (name) node.name = name;
    if (shape) node.shape = shape;
    node.group ??= current();
  }

  function openGroup(text) {
    const s = new Scanner(text);
    const m = s.take(/^([\p{L}\p{N}_][\p{L}\p{N}_.-]*)\s*\[/u);
    let id, name;
    if (m) {
      id = m[1];
      name = s.until(']');
      if (name === null || !s.done) return null;
    } else {
      name = label(text);
      id = /^[\p{L}\p{N}_.-]+$/u.test(text) ? text : newId(d, name);
    }
    const old = findGroup(d, id);
    if (old) return old;
    const node = findNode(d, id);
    d.nodes = d.nodes.filter((n) => n.id !== id);
    const group = { id, name, parent: node?.group ?? current() };
    d.groups.push(group);
    return group;
  }

  rows.forEach(({ line, text }) => {
    const fail = () => unknown.push({ line, text: text.trim() });
    if (/^\s*%%/.test(text)) return fail();
    for (const st of statements(text)) {
      const sub = st.match(/^subgraph\s+(.+)$/);
      if (sub) {
        const group = openGroup(sub[1].trim());
        if (!group) return fail();
        stack.push(group);
        opened.set(group.id, { line, text: text.trim() });
      } else if (st === 'end') {
        if (!stack.pop()) return fail();
      } else if (/^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\s/.test(st)) {
        return fail();
      } else {
        const chain = scanChain(st);
        if (!chain) return fail();
        chain.lists.flat().forEach(mention);
        chain.arrows.forEach((arrow, i) => {
          for (const a of chain.lists[i]) for (const b of chain.lists[i + 1]) pending.push([a.id, b.id, arrow, fail]);
        });
      }
    }
  });
  for (const g of stack) unknown.push(opened.get(g.id));
  for (const g of d.groups) {
    if (!d.nodes.some((n) => ancestors(d, n.id).includes(g.id))) unknown.push(opened.get(g.id));
  }
  d.groups = d.groups.filter((g) => d.nodes.some((n) => ancestors(d, n.id).includes(g.id)));
  // só no fim: um bloco pode virar grupo depois de já ter setas
  for (const [a, b, arrow, fail] of pending) if (!entity(d, a) || !entity(d, b) || !addEdge(d, a, b, arrow)) fail();
}

function parseState(rows, d, unknown) {
  const state = (text, start) => {
    const [id, name] = text === '[*]' ? (start ? ['inicio', 'início'] : ['fim', 'fim']) : [text, text];
    if (!findNode(d, id)) d.nodes.push({ id, name, shape: 'round', group: null });
    return id;
  };
  for (const { line, text } of rows) {
    const dir = text.match(/^\s*direction\s+(LR|TB|TD)\s*$/);
    const m = text.match(/^\s*(\[\*\]|[\p{L}\p{N}_]+)\s*-->\s*(\[\*\]|[\p{L}\p{N}_]+)\s*(?::\s*(.*?)\s*)?$/u);
    const alone = text.match(/^\s*([\p{L}\p{N}_]+)\s*$/u);
    if (dir) d.dir = dir[1] === 'LR' ? 'LR' : 'TD';
    else if (m) addEdge(d, state(m[1], true), state(m[2], false), { label: m[3] ? label(m[3]) : '' });
    else if (alone) state(alone[1]);
    else unknown.push({ line, text: text.trim() });
  }
}

/** Percorre os grupos na ordem em que são escritos: blocos de cada nível antes dos subgrupos. */
function walk(d, onNode, onGroup, parent = null, depth = 0) {
  for (const n of d.nodes) if (n.group === parent) onNode(n, depth);
  for (const g of d.groups) {
    if (g.parent !== parent) continue;
    const close = onGroup(g, depth);
    walk(d, onNode, onGroup, g.id, depth + 1);
    close?.();
  }
}

export function parse(text) {
  const d = emptyDiagram(), unknown = [];
  const rows = lines(text).map((t, i) => ({ line: i + 1, text: t })).filter((r) => r.text.trim());
  if (!rows.length) return { diagram: d, kind: 'flowchart', unknown };
  const head = rows.shift(), [first, ...more] = head.text.trim().split(';');
  const flow = first.match(/^(?:flowchart|graph)(?:\s+(TD|TB|LR|RL|BT))?\s*$/);
  if (more.join(';').trim()) rows.unshift({ line: head.line, text: more.join(';') });
  let kind = 'flowchart';
  if (flow) {
    d.dir = flow[1] === 'LR' ? 'LR' : 'TD';
    if (/RL|BT/.test(flow[1])) unknown.push({ line: head.line, text: head.text.trim() });
    parseFlow(rows, d, unknown);
  } else if (/^stateDiagram(-v2)?$/.test(first.trim())) {
    kind = 'state';
    d.dir = 'TD';
    parseState(rows, d, unknown);
  } else {
    kind = 'unsupported';
    unknown.push({ line: head.line, text: head.text.trim() });
  }
  // a mesma ordem em que serialize escreve, para o desenho não mudar ao reabrir
  const nodes = [], groups = [];
  walk(d, (n) => nodes.push(n), (g) => { groups.push(g); });
  Object.assign(d, { nodes, groups });
  const seen = new Set();
  const once = unknown.filter((u) => !seen.has(u.line) && seen.add(u.line)).sort((a, b) => a.line - b.line);
  return { diagram: d, kind, unknown: once };
}

export function serialize(d) {
  const out = [`flowchart ${d.dir}`], pad = (depth) => '    '.repeat(depth + 1);
  const q = (s) => `"${encode(s)}"`;
  const wrap = { box: (t) => `[${t}]`, db: (t) => `[(${t})]`, round: (t) => `(${t})`, diamond: (t) => `{${t}}` };
  walk(d,
    (n, depth) => out.push(pad(depth) + n.id + wrap[n.shape](q(n.name))),
    (g, depth) => {
      out.push(`${pad(depth)}subgraph ${g.id}[${q(g.name)}]`);
      return () => out.push(`${pad(depth)}end`);
    });
  for (const e of d.edges) {
    const arrow = (e.both ? '<' : '') + (e.dashed ? '-.->' : '-->');
    out.push(`    ${e.from} ${arrow}${e.label ? `|${q(e.label)}|` : ''} ${e.to}`);
  }
  return `${out.join('\n')}\n`;
}

/** Diagramas dentro de um .md (ou o próprio .mmd): [{ title, text, kind }] */
export function extractBlocks(text, filename) {
  const block = (title, body) => ({ title, text: body, kind: parse(body).kind });
  if (/\.mmd$/i.test(filename)) return [block('', text)];
  const out = [];
  let title = '', fence = null;
  const close = () => { if (fence?.mermaid) out.push(block(fence.title, fence.body.join('\n'))); fence = null; };
  for (const row of lines(text)) {
    const mark = row.match(/^\s*(`{3,}|~{3,})\s*(\S*)/);
    if (fence) {
      if (mark && mark[1].startsWith(fence.mark) && !mark[2]) close();
      else fence.body.push(row);
    } else if (mark) {
      fence = { mark: mark[1], mermaid: mark[2].toLowerCase() === 'mermaid', title, body: [] };
    } else {
      title = row.match(/^#{1,6}\s+(.*?)\s*#*\s*$/)?.[1] ?? title;
    }
  }
  close();
  return out;
}
