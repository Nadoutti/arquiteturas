// Página inicial: todos os desenhos, uma seção por pasta.
import { api } from './api.js';
import { HELP } from './help.js';
import { openImport } from './import.js';
import { createKeys } from './keys.js';
import { layout } from './layout.js';
import { parse, serialize } from './mermaid.js';
import { emptyDiagram, fold } from './model.js';
import { hintLabels } from './nav.js';
import { el, measure } from './render.js';
import { clearBackups, moveBackups } from './store.js';
import { h, helpPanel } from './ui.js';

// ---------- sem tela ----------

const split = (path) => { const i = path.lastIndexOf('/'); return [i < 0 ? '' : path.slice(0, i), path.slice(i + 1)]; };
const join = (folder, name) => (folder ? `${folder}/${name}` : name);

/** tree do servidor → [{ folder, open, drawings: [{ path, name, mtime, hash }] }]; folder '' é "Sem pasta". */
export function sections(tree, { filter, closed }) {
  const q = fold(filter.trim());
  // compara pasta por pasta, para "loja/interna" vir logo depois de "loja"
  const order = (a, b) => {
    const [x, y] = [a.split('/'), b.split('/')];
    const i = x.findIndex((part, k) => part !== y[k]);
    return i < 0 ? x.length - y.length : y[i] === undefined ? 1 : x[i].localeCompare(y[i], 'pt-BR');
  };
  return ['', ...[...tree.folders].sort(order)].map((folder) => ({
    folder,
    open: !!q || !closed.has(folder),
    drawings: tree.drawings
      .filter((d) => split(d.path)[0] === folder && fold(d.path).includes(q))
      .map((d) => ({ ...d, name: split(d.path)[1] }))
      .sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name, 'pt-BR')),
  })).filter((s) => !q || s.drawings.length || (s.folder && fold(s.folder).includes(q)));
}

/** Próxima seleção ao andar; cols é quantos cartões cabem numa linha. */
export function step(list, cols, sel, dir) {
  const rows = list.flatMap(({ folder, open, drawings }) => {
    const out = [[{ folder, path: null }]];
    for (let i = 0; open && i < drawings.length; i += cols) out.push(drawings.slice(i, i + cols).map(({ path }) => ({ folder, path })));
    return out;
  });
  const y = rows.findIndex((row) => row.some((c) => c.folder === sel.folder && c.path === sel.path));
  if (y < 0) return rows[0]?.[0] ?? sel;
  const x = rows[y].findIndex((c) => c.path === sel.path);
  if (dir === 'h') return rows[y][Math.max(0, x - 1)];
  if (dir === 'l' && sel.path === null) return rows[y + 1]?.[0].path != null ? rows[y + 1][0] : sel;
  if (dir === 'l') return rows[y][Math.min(rows[y].length - 1, x + 1)];
  const row = rows[y + (dir === 'j' ? 1 : -1)];
  return row ? row[Math.min(row.length - 1, x)] : sel;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Data curta: "hoje, 14:20", "ontem", "3 dez", "3 dez 2025". */
export function when(seconds, now = new Date()) {
  const d = new Date(seconds * 1000), yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return `hoje, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === yesterday.toDateString()) return 'ontem';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

// ---------- miniaturas ----------

const thumbs = new Map(); // hash → dados, ou null se não dá para desenhar

async function loadThumb({ path, hash }) {
  if (thumbs.has(hash)) return thumbs.get(hash);
  let data = null;
  try {
    data = await api.thumb(hash);
  } catch (err) {
    if (err.status === 0) return null; // servidor fora do ar: tenta de novo na próxima
    try {
      const { diagram } = parse((await api.read(path)).text);
      const r = await layout(diagram, measure), box = ({ x, y, w, h }) => [x, y, w, h].map(Math.round);
      data = {
        w: Math.round(r.w), h: Math.round(r.h),
        groups: diagram.groups.filter((g) => r.pos[g.id]).map((g) => box(r.pos[g.id])),
        boxes: diagram.nodes.filter((n) => r.pos[n.id]).map((n) => box(r.pos[n.id])),
        lines: r.edges.map((e) => e.points.map((p) => [Math.round(p.x), Math.round(p.y)])),
      };
      await api.saveThumb(hash, data);
    } catch { /* ilegível, ou não coube no cache: fica só o nome */ }
  }
  thumbs.set(hash, data);
  return data;
}

function drawThumb({ w, h: height, groups, boxes, lines }) {
  const svg = el('svg', { viewBox: `-8 -8 ${w + 16} ${height + 16}`, 'aria-hidden': 'true' });
  const rect = (cls) => ([x, y, bw, bh]) => el('rect', { class: cls, x, y, width: bw, height: bh, rx: 10 }, svg);
  groups.forEach(rect('frame'));
  for (const points of lines) el('polyline', { points: points.map((p) => p.join(',')).join(' ') }, svg);
  boxes.forEach(rect('box'));
  return svg;
}

// ---------- tela ----------

const KEYS = {
  h: 'h', j: 'j', k: 'k', l: 'l', ArrowLeft: 'h', ArrowDown: 'j', ArrowUp: 'k', ArrowRight: 'l',
  Enter: 'open', za: 'fold', '/': 'filter', a: 'newDrawing', A: 'newFolder', r: 'rename', m: 'move', d: 'remove',
  I: 'import', '?': 'help', Escape: 'escape',
};
const remembered = () => { try { return JSON.parse(localStorage.getItem('home')) ?? {}; } catch { return {}; } };
const title = (folder) => (folder ? folder.split('/').join(' / ') : 'Sem pasta');
const plural = (n) => (n === 0 ? 'vazia' : n === 1 ? '1 desenho' : `${n} desenhos`);

export function createHome(root, { onOpen, notice = '' }) {
  const saved = remembered();
  let tree = { folders: [], drawings: [] }, filter = '', closed = new Set(saved.closed ?? []);
  let sel = saved.sel ?? null, list = [];
  let prompt = null;   // { done(valor) → erro | undefined, change, cancel }
  let question = null; // função chamada se a resposta for y
  let hint = null;     // { labels: Map pasta→letra, typed, fn }
  let alive = true, loads = 0;
  const keys = createKeys(KEYS);

  const ui = {
    main: h('main', { class: 'home' }),
    label: h('label', { for: 'cmd' }), cmd: h('input', { id: 'cmd', autocomplete: 'off', spellcheck: false }),
    mode: h('span', { id: 'mode', class: 'NORMAL' }, 'NORMAL'), msg: h('span', { id: 'msg' }),
    help: helpPanel(HELP.home),
  };
  ui.line = h('div', { id: 'line', hidden: true }, ui.label, ui.cmd);
  root.replaceChildren(h('div', { class: 'screen' }, ui.main, ui.line,
    h('footer', { id: 'bar' }, ui.mode, h('span', { id: 'title' }, 'Desenhos'), ui.msg, h('span', { id: 'status' }, '? atalhos'))), ui.help);

  const msg = (text = '', bad = false) => { ui.msg.textContent = text; ui.msg.className = bad ? 'bad' : ''; };
  const explain = (err) => ({ 400: 'nome inválido', 404: 'não existe mais', 409: 'já existe um com esse nome' })[err.status]
    ?? (err.status === 0 ? 'o servidor está fora do ar' : `erro: ${err.message}`);
  const remember = () => { try { localStorage.setItem('home', JSON.stringify({ closed: [...closed], sel })); } catch { /* sem espaço */ } };
  const same = (a, b) => a && b && a.folder === b.folder && a.path === b.path;
  const at = ({ folder, path }) => path ?? `${folder}/`;

  // ---------- desenho da tela ----------
  function fixSelection() {
    const all = list.flatMap((s) => [{ folder: s.folder, path: null }, ...(s.open ? s.drawings.map(({ path }) => ({ folder: s.folder, path })) : [])]);
    if (all.some((x) => same(x, sel))) return;
    sel = all.find((x) => x.path === null && x.folder === sel?.folder) ?? all.find((x) => x.path) ?? all[0] ?? null;
  }

  function paint() {
    list = sections(tree, { filter, closed });
    fixSelection();
    const cls = (base, item) => base + (same(item, sel) ? ' current' : '');
    const empty = !tree.drawings.length && !tree.folders.length;
    ui.main.replaceChildren(
      ...(empty ? [h('p', { class: 'empty' }, 'Nenhum desenho ainda. ', h('kbd', {}, 'a'), ' cria um desenho, ', h('kbd', {}, 'A'), ' uma pasta e ', h('kbd', {}, 'I'), ' importa seus diagramas Mermaid.')] : []),
      ...(filter && !list.length ? [h('p', { class: 'empty' }, `Nada com "${filter}".`)] : []),
      ...list.map((s) => {
        const item = { folder: s.folder, path: null };
        const head = h('h2', { class: cls('folder', item), 'data-at': at(item) },
          h('span', { class: 'arrow' }, s.open ? '▾' : '▸'), h('span', {}, title(s.folder)), h('span', { class: 'count' }, plural(s.drawings.length)));
        head.addEventListener('click', () => { if (idle()) { sel = item; ACTIONS.fold(); } });
        if (hint?.labels.get(s.folder)?.startsWith(hint.typed)) head.prepend(h('span', { class: 'letter' }, hint.labels.get(s.folder)));
        const grid = h('div', { class: 'grid' }, ...(s.open ? s.drawings : []).map((d) => {
          const card = h('article', { class: cls('card', { folder: s.folder, path: d.path }), 'data-at': d.path },
            h('div', { class: 'thumb' }), h('strong', {}, d.name), h('time', {}, when(d.mtime)));
          const data = thumbs.get(d.hash);
          if (data?.boxes.length) card.firstChild.append(drawThumb(data));
          card.addEventListener('click', () => { if (idle()) { sel = { folder: s.folder, path: d.path }; ACTIONS.open(); } });
          return card;
        }));
        return h('section', {}, head, grid);
      }));
    ui.main.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
    remember();
  }

  async function fillThumbs() {
    for (const d of tree.drawings) {
      const data = await loadThumb(d);
      if (!alive) return;
      const card = [...ui.main.querySelectorAll('.card')].find((c) => c.dataset.at === d.path);
      if (data?.boxes.length && card && !card.querySelector('svg')) card.firstChild.append(drawThumb(data));
      await new Promise((r) => setTimeout(r)); // deixa o teclado responder entre uma e outra
    }
  }

  async function load() {
    const mine = ++loads;
    try {
      const next = await api.tree();
      if (!alive || mine !== loads) return;
      tree = next;
    } catch (err) {
      if (!alive) return;
      msg(explain(err), true);
      if (err.status === 0) setTimeout(() => alive && load(), 2000);
      return;
    }
    paint();
    ui.main.classList.add('ready');
    fillThumbs();
  }

  // ---------- pedir um texto ----------
  const idle = () => !prompt && !question && !hint && ui.help.hidden;
  function openPrompt(label, value, options) {
    prompt = options;
    ui.label.textContent = label;
    ui.cmd.value = value;
    ui.line.hidden = false;
    ui.mode.textContent = ui.mode.className = 'INSERT';
    ui.cmd.focus();
  }
  function closePrompt() {
    prompt = null;
    ui.line.hidden = true;
    ui.cmd.blur();
    ui.mode.textContent = ui.mode.className = 'NORMAL';
  }
  let sending = false;
  ui.cmd.addEventListener('input', () => { msg(); prompt?.change?.(ui.cmd.value); });
  ui.cmd.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.isComposing || !prompt) return;
    if (e.key === 'Tab') e.preventDefault();
    if (e.key === 'Escape') { e.preventDefault(); const { cancel } = prompt; closePrompt(); msg(); cancel?.(); }
    if (e.key !== 'Enter' || sending) return;
    e.preventDefault();
    sending = true;
    const mine = prompt, error = await mine.done(ui.cmd.value.trim());
    sending = false;
    if (error) msg(error, true);
    else if (prompt === mine) closePrompt();
  });

  /** Pede um nome e tenta fazer algo com ele; se falhar, mantém o texto e mostra o motivo. */
  function askName(label, value, fn) {
    openPrompt(label, value, {
      async done(name) {
        if (!name) return undefined;
        try { await fn(name); } catch (err) { return explain(err); }
        return undefined;
      },
    });
  }

  // ---------- ações ----------
  const folderName = (folder) => (folder ? `"${folder}"` : '"Sem pasta"');
  async function reload(next) { sel = next; await load(); }

  const ACTIONS = {
    open: () => { if (sel?.path) onOpen(sel.path); else ACTIONS.fold(); },
    fold: () => {
      const { folder } = sel;
      if (!closed.delete(folder)) { closed.add(folder); sel = { folder, path: null }; }
      paint();
    },
    filter: () => openPrompt('/', filter, {
      change: (value) => { filter = value; sel = null; paint(); },
      cancel: () => { filter = ''; paint(); },
      done: () => {},
    }),
    escape: () => { if (filter) { filter = ''; paint(); } },
    newDrawing: () => {
      const { folder } = sel;
      askName(`novo desenho em ${folderName(folder)}:`, '', async (name) => {
        const path = join(folder, name);
        await api.write(path, serialize(emptyDiagram()), null);
        sel = { folder: split(path)[0], path };
        remember();
        onOpen(path);
      });
    },
    newFolder: () => {
      const { folder } = sel;
      askName(folder ? `nova pasta em ${folderName(folder)}:` : 'nova pasta:', '', async (name) => {
        const path = join(folder, name);
        await api.folder(path);
        await reload({ folder: path, path: null });
      });
    },
    rename: () => {
      const { folder, path } = sel, kind = path === null ? 'folder' : 'drawing', from = path ?? folder;
      if (!from) return msg('"Sem pasta" não pode ser renomeada', true);
      const [parent, name] = split(from);
      askName('novo nome:', name, async (value) => {
        const to = join(parent, value);
        if (to === from) return;
        await api.move(kind, from, to);
        moveBackups(kind, from, to);
        await reload(kind === 'folder' ? { folder: to, path: null } : { folder: split(to)[0], path: to });
      });
    },
    move: () => {
      const { folder, path } = sel, kind = path === null ? 'folder' : 'drawing', from = path ?? folder;
      if (!from) return msg('"Sem pasta" não pode ser movida', true);
      const [parent, name] = split(from);
      const inside = (f) => kind === 'folder' && (f === from || f.startsWith(`${from}/`));
      const targets = list.map((s) => s.folder).filter((f) => f !== parent && !inside(f));
      if (!targets.length) return msg('não há outra pasta para onde mover', true);
      msg('mover para qual pasta?');
      hint = {
        labels: hintLabels(targets), typed: '',
        async fn(to) {
          const dest = join(to, name);
          try {
            await api.move(kind, from, dest);
            moveBackups(kind, from, dest);
            await reload(kind === 'folder' ? { folder: dest, path: null } : { folder: to, path: dest });
          } catch (err) { msg(explain(err), true); }
        },
      };
      paint();
    },
    remove: () => {
      const { folder, path } = sel;
      if (path === null && !folder) return msg('"Sem pasta" não pode ser apagada', true);
      const n = tree.drawings.filter((d) => d.path.startsWith(`${folder}/`)).length;
      msg(path ? `apagar "${split(path)[1]}"? y confirma` : `apagar a pasta "${folder}", com ${n === 1 ? '1 desenho' : `${n} desenhos`}? y confirma`, true);
      question = async () => {
        try {
          const next = path ? { folder, path: null } : { folder: '', path: null };
          await api.trash(path ? 'drawing' : 'folder', path ?? folder);
          clearBackups(path ? 'drawing' : 'folder', path ?? folder);
          await reload(next);
        } catch (err) { msg(explain(err), true); }
      };
    },
    import: () => {
      const { folder } = sel;
      openImport(root, {
        folder,
        existing: tree.drawings.filter((d) => split(d.path)[0] === folder).map((d) => split(d.path)[1]),
        async onDone(message) { await load(); if (message) msg(message); },
      });
    },
    help: () => { ui.help.hidden = false; },
  };

  function walk(dir) {
    const grid = [...ui.main.querySelectorAll('.grid')].find((g) => g.children.length);
    const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1;
    sel = step(list, cols, sel, dir);
    for (const x of ui.main.querySelectorAll('[data-at]')) x.classList.toggle('current', x.dataset.at === at(sel));
    ui.main.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
    remember();
  }

  // ---------- teclado ----------
  function onKey(e) {
    if (e.isComposing) return;
    const panel = root.querySelector('#import');
    if (panel) return panel.focus(); // clicaram fora dele
    if (prompt) return ui.cmd.focus();
    if (!ui.help.hidden) {
      if (['Escape', '?', 'q', 'Enter'].includes(e.key)) { e.preventDefault(); ui.help.hidden = true; }
      return;
    }
    if (question || hint) {
      if (e.key.length > 1 && e.key !== 'Escape') return;
      e.preventDefault();
      if (question) {
        const yes = question;
        question = null;
        msg();
        return e.key === 'y' ? yes() : undefined;
      }
      hint.typed += e.key.toLowerCase();
      const left = [...hint.labels].filter(([, l]) => l.startsWith(hint.typed)), { fn } = hint;
      if (left.length > 1 || (left.length === 1 && left[0][1] !== hint.typed)) return paint();
      hint = null;
      msg();
      paint();
      return left.length ? fn(left[0][0]) : undefined;
    }
    const got = keys.feed(e);
    if (!got) return;
    e.preventDefault();
    if (got.pending) return msg(got.pending);
    msg();
    if (!sel && !['filter', 'escape', 'help'].includes(got.action)) return;
    if (got.action.length === 1) walk(got.action);
    else ACTIONS[got.action]();
  }
  const onFocus = () => { if (idle()) load(); };
  document.addEventListener('keydown', onKey);
  window.addEventListener('focus', onFocus);
  if (notice) msg(notice, true);
  load();

  return {
    reload: (next) => reload(next ?? sel), msg,
    destroy() {
      alive = false;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('focus', onFocus);
      root.replaceChildren();
    },
  };
}
