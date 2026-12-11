// Diagrama: blocos, setas e grupos. Sem tela.
//   Diagram = { dir: 'LR'|'TD', nodes: [Node], edges: [Edge], groups: [Group] }
//   Node    = { id, name, shape: 'box'|'db'|'round'|'diamond', group: id|null }
//   Edge    = { id, from, to, both, dashed, label }   from/to: bloco ou grupo
//   Group   = { id, name, parent: id|null }           ids únicos entre blocos e grupos

export const fold = (s) => s.split('').map((c) => c.normalize('NFD')[0].toLowerCase()).join('');

export const emptyDiagram = () => ({ dir: 'LR', nodes: [], edges: [], groups: [] });

export const findNode = (d, id) => d.nodes.find((n) => n.id === id);
export const findGroup = (d, id) => d.groups.find((g) => g.id === id);
export const entity = (d, id) => findNode(d, id) || findGroup(d, id);

// palavras que o Mermaid não aceita como id
const RESERVED = /^(end|graph|subgraph|flowchart|class|classdef|style|click|default|linkstyle|direction)$/;

export function newId(d, name) {
  let base = fold(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!base || RESERVED.test(base) || /^\d/.test(base)) base = `n_${base}`.replace(/_$/, '');
  let id = base;
  for (let i = 2; entity(d, id); i++) id = `${base}_${i}`;
  return id;
}

export function addNode(d, { name, shape = 'box', group = null }) {
  const node = { id: newId(d, name), name, shape, group };
  d.nodes.push(node);
  return node;
}

/** Grupos que contêm o bloco ou grupo, do mais externo ao mais próximo. */
export function ancestors(d, id) {
  const out = [];
  let g = findNode(d, id)?.group ?? findGroup(d, id)?.parent ?? null;
  for (; g && !out.includes(g); g = findGroup(d, g)?.parent ?? null) out.unshift(g);
  return out;
}

export const leaves = (d, groupId) => d.nodes.filter((n) => ancestors(d, n.id).includes(groupId)).map((n) => n.id);

const contains = (d, a, b) => ancestors(d, b).includes(a) || ancestors(d, a).includes(b);

/** Cria a seta sem juntar com as que já existem; null se um lado contém o outro. */
export function addEdge(d, from, to, { both = false, dashed = false, label = '' } = {}) {
  if (contains(d, from, to) || (from === to && findGroup(d, from))) return null;
  const last = d.edges.reduce((max, e) => Math.max(max, +e.id.slice(1)), 0);
  const edge = { id: `e${last + 1}`, from, to, both, dashed, label };
  d.edges.push(edge);
  return edge;
}

/** Liga dois itens, aproveitando uma seta que já exista entre eles. */
export function connect(d, from, to, opts = {}) {
  const { both = false, dashed = false, label = '' } = opts;
  const same = d.edges.find((e) => e.from === from && e.to === to && (!label || !e.label || e.label === label));
  if (same) {
    if (both && from !== to) {
      same.both = true;
      d.edges = d.edges.filter((e) => e.from !== to || e.to !== from || e.label);
    }
    same.dashed ||= dashed;
    if (label) same.label = label;
    return same;
  }
  // uma seta de ida e volta já liga neste sentido; e uma simples, no contrário, pode virar ida e volta
  const reverse = !label && from !== to && d.edges.find((e) => e.from === to && e.to === from && (e.both || (both && !e.label)));
  if (reverse) {
    reverse.both = true;
    return reverse;
  }
  return addEdge(d, from, to, opts);
}

export const edgesBetween = (d, a, b) =>
  d.edges.filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));

/** Alterna entre uma seta simples e uma de ida e volta. Duas setas opostas viram uma só. */
export function toggleTwoWay(d, a, b) {
  const [edge] = edgesBetween(d, a, b);
  const opposite = !edge.both && d.edges.find((e) => e !== edge && e.from === edge.to && e.to === edge.from);
  edge.both = !edge.both;
  if (!opposite) return;
  edge.label = [edge.label, opposite.label].filter(Boolean).join(' / ');
  d.edges = d.edges.filter((e) => e !== opposite);
}

/** Como connect, mas se já houver uma seta de ida e volta, a separa em duas. */
export function connectOneWay(d, from, to) {
  const twoWay = from !== to && edgesBetween(d, from, to).find((e) => e.both);
  if (!twoWay) return connect(d, from, to);
  twoWay.both = false;
  return addEdge(d, twoWay.to, twoWay.from, { dashed: twoWay.dashed });
}

export function disconnect(d, a, b) {
  const gone = edgesBetween(d, a, b);
  d.edges = d.edges.filter((e) => !gone.includes(e));
}

export const neighbors = (d, id) => [...new Set(d.edges.flatMap((e) =>
  e.from === id && e.to !== id ? [e.to] : e.to === id && e.from !== id ? [e.from] : []))];

/** Tira grupos vazios e setas que ficaram sem uma das pontas. */
function prune(d) {
  for (let before = -1; before !== d.groups.length;) {
    before = d.groups.length;
    d.groups = d.groups.filter((g) => d.nodes.some((n) => n.group === g.id) || d.groups.some((x) => x.parent === g.id));
  }
  d.edges = d.edges.filter((e) => entity(d, e.from) && entity(d, e.to));
}

/** Apaga blocos e devolve o id que deve ficar selecionado, ou null. */
export function removeNodes(d, ids) {
  const gone = new Set(ids);
  const before = d.edges.find((e) => gone.has(e.to) && !gone.has(e.from))?.from;
  const after = d.edges.find((e) => gone.has(e.from) && !gone.has(e.to))?.to;
  d.nodes = d.nodes.filter((n) => !gone.has(n.id));
  prune(d);
  return [before, after, d.nodes[0]?.id].find((id) => id && entity(d, id)) ?? null;
}

/** Agrupa blocos. Grupos inteiros dentro da seleção são embrulhados, e não desfeitos. */
export function makeGroup(d, ids, name) {
  const picked = new Set(ids);
  const isFull = (g) => leaves(d, g).every((id) => picked.has(id));
  const open = ids.map((id) => ancestors(d, id).filter((g) => !isFull(g)));
  let depth = 0;
  while (open.every((c) => c[depth] && c[depth] === open[0][depth])) depth++;
  const tops = new Set(ids.map((id) => ancestors(d, id).find(isFull) ?? id));
  const group = { id: newId(d, name), name, parent: open[0][depth - 1] ?? null };
  d.groups.push(group);
  for (const id of tops) {
    const node = findNode(d, id);
    if (node) node.group = group.id;
    else findGroup(d, id).parent = group.id;
  }
  prune(d);
  return group;
}

/** Tira a moldura e as setas ligadas a ela; os blocos ficam. */
export function removeGroup(d, id) {
  const { parent } = findGroup(d, id);
  for (const n of d.nodes) if (n.group === id) n.group = parent;
  for (const g of d.groups) if (g.parent === id) g.parent = parent;
  d.groups = d.groups.filter((g) => g.id !== id);
  prune(d);
}

/** Id do bloco (ou grupo) com esse nome. Entre repetidos, o primeiro em `order`. */
export function findByName(d, name, order) {
  const rank = (x) => (order.includes(x.id) ? order.indexOf(x.id) : Infinity);
  const pick = (list) => list.filter((x) => fold(x.name) === fold(name)).sort((a, b) => rank(a) - rank(b) || 0)[0]?.id;
  return pick(d.nodes) ?? pick(d.groups) ?? null;
}

/** Desfazer e refazer por cópias do estado. */
export class History {
  #past = [];
  #future = [];

  push(state) {
    this.#past.push(JSON.stringify(state));
    this.#future = [];
  }

  #swap(from, to, state) {
    if (!from.length) return null;
    to.push(JSON.stringify(state));
    return JSON.parse(from.pop());
  }

  undo(state) { return this.#swap(this.#past, this.#future, state); }
  redo(state) { return this.#swap(this.#future, this.#past, state); }
}
