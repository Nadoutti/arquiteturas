// Andar pelo desenho: vizinhos, etiquetas e busca no estilo flash.nvim. Sem tela.
import { fold } from './model.js';

const LETTERS = [...'asdfghjklqwertyuiopzxcvbnm'];
const center = ({ x, y, w, h }) => [x + w / 2, y + h / 2];

/** Item mais próximo na direção h/j/k/l, ou null. pos: { [id]: { x, y, w, h } } */
export function nearest(pos, id, dir) {
  const [cx, cy] = center(pos[id]);
  const sign = dir === 'h' || dir === 'k' ? -1 : 1;
  let best = null, score = Infinity;
  for (const other of Object.keys(pos)) {
    const [x, y] = center(pos[other]);
    const [ahead, aside] = dir === 'h' || dir === 'l' ? [(x - cx) * sign, Math.abs(y - cy)] : [(y - cy) * sign, Math.abs(x - cx)];
    if (other === id || ahead < 8) continue;
    const cost = ahead + aside * 2 + (aside > ahead * 1.5 ? 1000 : 0); // fora do cone, só se não houver outro
    if (cost < score) [best, score] = [other, cost];
  }
  return best;
}

export function byDistance(pos, id) {
  if (!pos[id]) return Object.keys(pos);
  const [cx, cy] = center(pos[id]);
  const far = (other) => { const [x, y] = center(pos[other]); return Math.hypot(x - cx, y - cy); };
  return Object.keys(pos).sort((a, b) => far(a) - far(b));
}

/** Map id → letras: uma até 26 itens, duas acima disso. */
export function hintLabels(ids) {
  const n = LETTERS.length;
  const label = (i) => (ids.length <= n ? LETTERS[i] : LETTERS[Math.floor(i / n) % n] + LETTERS[i % n]);
  return new Map(ids.map((id, i) => [id, label(i)]));
}

/** items: [{ id, name }] do mais próximo ao mais distante. Letras que continuam a busca não viram etiqueta. */
export function flash(items, query, current) {
  const q = fold(query), hits = new Map(), next = new Set();
  for (const { id, name } of q ? items : []) {
    const text = fold(name);
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
      if (!hits.has(id)) hits.set(id, i);
      if (text[i + q.length]) next.add(text[i + q.length]);
    }
  }
  const order = [...hits.keys()].filter((id) => id !== current);
  const free = [...LETTERS, ...LETTERS.map((l) => l.toUpperCase())].filter((l) => !next.has(l.toLowerCase()));
  return { hits, order, labels: new Map(order.slice(0, free.length).map((id, i) => [id, free[i]])) };
}
