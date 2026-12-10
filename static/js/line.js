// Linha rápida (:). Sem tela.   web > api <> redis, (postgres) : texto
import { addNode, connect, findByName, findNode, fold } from './model.js';

const COMMANDS = { w: 'w', q: 'q', wq: 'q', x: 'q' };

export function parseLine(text, hasCurrent) {
  const command = COMMANDS[text.trim()];
  if (command) return { command };
  // também aceita as setas e o & do Mermaid
  let s = text.replace(/<-+>/g, '<>').replace(/-+>/g, '>').replace(/<-+/g, '<').replace(/\s&\s/g, ', ');
  const [, body, label] = s.match(/^(.*?)\s:\s+(.+)$/) ?? [null, s, ''];
  const parts = body.split(/(<>|>|<)/);
  const ops = parts.filter((_, i) => i % 2);
  const lists = parts.filter((_, i) => i % 2 === 0).map((list) =>
    list.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
      const db = x.match(/^\((.+)\)$/);
      return db ? { name: db[1].trim(), db: true } : { name: x, db: false };
    }));
  if (!lists[0].length && !(ops.length && hasCurrent)) return { error: 'falta um bloco no começo' };
  const empty = lists.findIndex((list, i) => i > 0 && !list.length);
  if (empty > 0) return { error: `falta um bloco depois de "${ops[empty - 1]}"` };
  return { lists, ops, label: label.trim() };
}

/** Aplica no diagrama e devolve o id que fica selecionado. */
export function applyLine(d, { lists, ops, label }, { current, order }) {
  const ids = lists.map((list) => (list.length ? list.map(({ name, db }) => {
    const id = findByName(d, name, order) ?? addNode(d, { name }).id;
    if (db && findNode(d, id)) findNode(d, id).shape = 'db';
    return id;
  }) : [current]));
  ops.forEach((op, i) => {
    for (const a of ids[i]) {
      for (const b of ids[i + 1]) {
        if (op === '<') connect(d, b, a, { label });
        else connect(d, a, b, { both: op === '<>', label });
      }
    }
  });
  return ids.at(-1)[0];
}

/** Nomes que completam o último trecho: os que começam com ele, depois os que o contêm. */
export function complete(text, names) {
  const prefix = text.match(/^(.*[<>,(]\s*|\s*)/)[0];
  const part = fold(text.slice(prefix.length));
  const starts = names.filter((n) => fold(n).startsWith(part));
  const inside = names.filter((n) => !starts.includes(n) && fold(n).includes(part));
  return { prefix, options: [...new Set([...starts, ...inside])] };
}
