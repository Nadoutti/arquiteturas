// Posições → SVG.
import { ancestors } from './model.js';

const NS = 'http://www.w3.org/2000/svg';
const LINE = 19;

export function el(tag, attrs = {}, parent = null, text = null) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== null) e.textContent = text;
  parent?.append(e);
  return e;
}

let ctx = null;
/** Tamanho de um texto, com quebras de linha. */
export function measure(text) {
  ctx ??= document.createElement('canvas').getContext('2d');
  ctx.font = `600 14px ${getComputedStyle(document.body).fontFamily}`;
  const rows = text.split('\n');
  return { w: Math.ceil(Math.max(...rows.map((r) => ctx.measureText(r).width))), h: rows.length * LINE };
}

export function createSvg() {
  const svg = el('svg');
  const marker = el('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, el('defs', {}, svg));
  el('path', { d: 'M0 0 10 5 0 10z', fill: 'context-stroke' }, marker);
  const view = el('g', { id: 'view' }, svg);
  for (const id of ['groups', 'edges', 'nodes']) el('g', { id }, view);
  return svg;
}

function outline(shape, w, h, parent) {
  if (shape === 'db') {
    el('path', { class: 's', d: `M0 9v${h - 18}a${w / 2} 9 0 0 0 ${w} 0V9` }, parent);
    el('ellipse', { class: 's', cx: w / 2, cy: 9, rx: w / 2, ry: 9 }, parent);
  } else if (shape === 'diamond') {
    el('path', { class: 's', d: `M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}z` }, parent);
  } else {
    el('rect', { class: 's', width: w, height: h, rx: shape === 'round' ? Math.min(h / 2, 24) : 10 }, parent);
  }
}

/** Nome em uma ou mais linhas, com o trecho buscado em destaque. */
function writeName(name, x, y, match, parent) {
  const rows = name.split('\n');
  let start = 0;
  rows.forEach((row, i) => {
    const text = el('text', { x, y: y + (i - (rows.length - 1) / 2) * LINE }, parent);
    const from = match ? Math.max(0, match[0] - start) : row.length;
    const to = match ? Math.max(0, match[0] + match[1] - start) : row.length;
    el('tspan', {}, text, row.slice(0, from));
    if (from < Math.min(to, row.length)) el('tspan', { class: 'match' }, text, row.slice(from, to));
    if (to < row.length && from < row.length) el('tspan', {}, text, row.slice(to));
    start += row.length + 1;
  });
}

function writeTag(letters, parent) {
  const tag = el('g', { class: 'tag' }, parent), w = letters.length * 10 + 14;
  el('rect', { x: -10, y: -12, width: w, height: 24, rx: 6 }, tag);
  el('text', { x: -10 + w / 2, y: 0 }, tag, letters);
}

/**
 * opts: { current: id, selected: Set, labels: Map id→letras, matches: Map id→[início, tamanho] | null, zoom }
 * Devolve a transformação aplicada: { k, x, y }.
 */
export function renderDiagram(svg, d, result, { current, selected, labels, matches, zoom }) {
  const { pos } = result, W = svg.clientWidth, H = svg.clientHeight, margin = 50;
  const fit = Math.min(1.15, (W - margin * 2) / (result.w || 1), (H - margin * 2) / (result.h || 1));
  const k = Math.max(fit, 0.5) * zoom, here = pos[current];
  const view = { k, x: (W - result.w * k) / 2, y: (H - result.h * k) / 2 };
  if (here && result.w * k > W) view.x = W / 2 - (here.x + here.w / 2) * k;
  if (here && result.h * k > H) view.y = H / 2 - (here.y + here.h / 2) * k;
  svg.querySelector('#view').style.transform = `translate(${view.x}px, ${view.y}px) scale(${k})`;

  const [groups, edges, nodes] = ['#groups', '#edges', '#nodes'].map((id) => svg.querySelector(id));
  const classes = (kind, id) => [kind, id === current && 'current', selected.has(id) && 'selected',
    matches && !matches.has(id) && kind === 'node' && 'dim'].filter(Boolean).join(' ');

  groups.replaceChildren();
  for (const g of [...d.groups].sort((a, b) => ancestors(d, a.id).length - ancestors(d, b.id).length)) {
    const p = pos[g.id];
    if (!p) continue;
    const box = el('g', { class: classes('group', g.id), 'data-name': g.name }, groups);
    el('rect', { class: 's', x: p.x, y: p.y, width: p.w, height: p.h, rx: 12 }, box);
    const at = matches?.get(g.id), title = el('text', { x: p.x + 14, y: p.y + 25 }, box);
    el('tspan', at ? { class: 'match' } : {}, title, g.name.replace(/\n/g, ' '));
    if (labels.has(g.id)) writeTag(labels.get(g.id), el('g', { transform: `translate(${p.x},${p.y})` }, box));
  }

  edges.replaceChildren();
  for (const { id, points, label } of result.edges) {
    const e = d.edges.find((x) => x.id === id);
    if (!e) continue;
    const hot = e.from === current || e.to === current;
    const path = el('path', {
      class: ['edge', e.dashed && 'dashed', hot && 'hot'].filter(Boolean).join(' '),
      d: `M${points.map((p) => `${p.x} ${p.y}`).join('L')}`, 'marker-end': 'url(#arrow)',
    }, edges);
    if (e.both) path.setAttribute('marker-start', 'url(#arrow)');
    if (label && e.label) el('text', { class: 'edge-label', x: label.x, y: label.y }, edges, e.label.replace(/\n/g, ' '));
  }

  // os elementos dos blocos são reaproveitados para deslizarem até a nova posição
  const kept = (svg.blocks ??= new Map());
  for (const [id, x] of kept) if (!d.nodes.some((n) => n.id === id)) { x.remove(); kept.delete(id); }
  for (const n of d.nodes) {
    const p = pos[n.id];
    if (!p) continue;
    if (!kept.has(n.id)) kept.set(n.id, el('g', {}, nodes));
    const x = kept.get(n.id);
    x.replaceChildren();
    x.style.transform = `translate(${p.x}px, ${p.y}px)`;
    x.setAttribute('class', classes('node', n.id));
    x.dataset.name = n.name;
    outline(n.shape, p.w, p.h, x);
    writeName(n.name, p.w / 2, p.h / 2 + (n.shape === 'db' ? 6 : 0), matches?.get(n.id), x);
    if (labels.has(n.id)) writeTag(labels.get(n.id), x);
  }
  return view;
}
