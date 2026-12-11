// O editor: modos, atalhos e ações sobre um desenho.
import * as m from './model.js';
import { serialize } from './mermaid.js';
import { applyLine, complete, parseLine } from './line.js';
import { byDistance, flash, hintLabels, nearest } from './nav.js';
import { createKeys } from './keys.js';
import { layout } from './layout.js';
import { createSvg, measure, renderDiagram } from './render.js';
import { HELP } from './help.js';
import { h, helpPanel } from './ui.js';

const MOTIONS = {
  h: 'left', j: 'down', k: 'up', l: 'right', ArrowLeft: 'left', ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'right',
  f: 'jump', '/': 'search', zi: 'zoomIn', zo: 'zoomOut', zz: 'zoomReset', Escape: 'escape', '?': 'help',
};
const NORMAL = {
  ...MOTIONS, ':': 'line', o: 'newAfter', O: 'newBefore', a: 'newLoose', i: 'rename', c: 'connect', x: 'disconnect',
  e: 'edgeLabel', t: 'dash', b: 'twoWay', s: 'shape', dd: 'remove', u: 'undo', 'Ctrl+r': 'redo', V: 'visual', gs: 'group', gu: 'ungroup',
  '-': 'outer', Enter: 'inner', gr: 'rotate', yy: 'copy', ' ff': 'home',
};
const VISUAL = { ...MOTIONS, V: 'escape', ' ': 'toggle', gs: 'group', d: 'removeSelected' };
const READ_ONLY = new Set(['line', 'newAfter', 'newBefore', 'newLoose', 'rename', 'connect', 'disconnect', 'edgeLabel',
  'dash', 'twoWay', 'shape', 'remove', 'undo', 'redo', 'visual', 'group', 'ungroup', 'rotate']);

export function createEditor(root, { onChange = () => {}, onSave = () => {}, onHome = () => {} } = {}) {
  let d = m.emptyDiagram(), current = null, mode = 'NORMAL', zoom = 1, options = {};
  let history = new m.History(), selected = new Set();
  let result = { pos: {}, edges: [], w: 0, h: 0 }, view = { k: 1, x: 0, y: 0 };
  let hint = null;   // { labels, typed, fn }      esperando a letra de um bloco
  let search = null; // { query, ...flash() }      busca com /
  let insert = null; // { at, done, next }         digitando um nome
  let tab = null;    // { list, index, prefix }   completando na linha rápida
  let question = null; // { text, answers, chosen } esperando uma resposta
  let waiting = null;  // pergunta que espera a digitação terminar
  let runs = 0, finished = 0;
  const normalKeys = createKeys(NORMAL), visualKeys = createKeys(VISUAL);

  // ---------- tela ----------
  const svg = createSvg();
  const ui = {
    insert: h('input', { id: 'insert', hidden: true, autocomplete: 'off', spellcheck: false, 'aria-label': 'Nome' }),
    welcome: h('div', { class: 'welcome', hidden: true },
      h('p', {}, h('kbd', {}, ':'), ' escreve uma ideia inteira, como ', h('code', {}, 'web > api > fila, (postgres)')),
      h('p', {}, h('kbd', {}, 'o'), ' cria um bloco · ', h('kbd', {}, '?'), ' mostra os atalhos')),
    notice: h('div', { id: 'notice', hidden: true }),
    suggestions: h('div', { id: 'suggestions', hidden: true }),
    cmd: h('input', { id: 'cmd', autocomplete: 'off', spellcheck: false }),
    mode: h('span', { id: 'mode' }), title: h('span', { id: 'title' }), msg: h('span', { id: 'msg' }), status: h('span', { id: 'status' }),
    help: helpPanel(HELP.editor),
  };
  ui.line = h('div', { id: 'line', hidden: true }, h('label', { for: 'cmd' }, ':'), ui.cmd);
  const stage = h('div', { id: 'stage' }, svg, ui.welcome, ui.insert, ui.notice);
  root.replaceChildren(h('div', { class: 'screen' }, stage, ui.suggestions, ui.line,
    h('footer', { id: 'bar' }, ui.mode, ui.title, ui.msg, ui.status)), ui.help);

  /** Enquanto há uma pergunta, só ela aparece no rodapé. */
  function msg(text = '', bad = false) { if (!question) write(text, bad); }
  function write(text, bad) { ui.msg.textContent = text; ui.msg.className = bad ? 'bad' : ''; }
  function setStatus(text, bad = false) { ui.status.textContent = text; ui.status.className = bad ? 'bad' : ''; }
  function setMode(next) {
    mode = next;
    if (mode !== 'VISUAL') selected.clear();
    ui.mode.textContent = mode;
    ui.mode.className = mode;
    normalKeys.reset(); visualKeys.reset();
  }

  function paint() {
    const searching = search?.query ? search : null;
    const labels = new Map([...(searching ?? hint)?.labels ?? []].filter(([, l]) => searching || l.startsWith(hint.typed)));
    const matches = searching ? new Map([...searching.hits].map(([id, at]) => [id, [at, searching.query.length]])) : hint ? new Map([...labels.keys()].map((id) => [id, [0, 0]])) : null;
    view = renderDiagram(svg, d, result, { current, selected, labels, matches, zoom });
    ui.welcome.hidden = d.nodes.length > 0 || !!insert || options.readOnly;
    placeInsert();
  }

  async function draw() {
    const run = ++runs;
    paint();
    let next;
    try {
      next = await layout(d, measure);
    } catch (err) {
      console.error(err);
      msg('não consegui organizar este desenho', true);
      finished = Math.max(finished, run);
      return;
    }
    if (run !== runs) return; // já existe um mais novo
    result = next;
    finished = run;
    paint();
  }

  // ---------- mudanças ----------
  const state = () => ({ d, current });
  const copy = (x) => JSON.parse(JSON.stringify(x));

  /** Faz uma mudança que pode ser desfeita. Se nada mudou, não conta. */
  function commit(fn) {
    const before = copy(state());
    const id = fn();
    if (id !== undefined) current = id;
    if (JSON.stringify(before.d) !== JSON.stringify(d)) {
      history.push(before);
      onChange(d);
    }
    draw();
  }
  function restore(saved, empty) {
    if (!saved) return msg(empty);
    ({ d, current } = saved);
    onChange(d);
    draw();
  }

  const nodePos = () => Object.fromEntries(d.nodes.filter((n) => result.pos[n.id]).map((n) => [n.id, result.pos[n.id]]));
  const near = () => byDistance(result.pos, current).filter((id) => m.entity(d, id));
  const isGroup = (id) => !!m.findGroup(d, id);
  const everything = () => [...near(), ...[...d.nodes, ...d.groups].map((x) => x.id)].filter((id, i, all) => all.indexOf(id) === i);

  function go(id) {
    current = id;
    if (mode === 'VISUAL') (isGroup(id) ? m.leaves(d, id) : [id]).forEach((x) => selected.add(x));
    paint();
  }

  function move(dir) {
    const pos = nodePos();
    if (isGroup(current)) {
      for (const id of m.leaves(d, current)) delete pos[id];
      pos[current] = result.pos[current];
    }
    if (!pos[current]) { if (d.nodes.length) go(d.nodes[0].id); return; }
    const next = nearest(pos, current, dir);
    if (next) go(next);
  }

  // ---------- etiquetas ----------
  function ask(ids, fn, auto = false) {
    if (!ids.length) return msg('nenhum bloco para isso', true);
    if (auto && ids.length === 1) return fn(ids[0]);
    hint = { labels: hintLabels(ids), typed: '', fn };
    paint();
  }
  function hintKey(key) {
    const { fn } = hint;
    if (key === 'Escape') hint = null;
    else if (key.length === 1) {
      hint.typed += key.toLowerCase();
      const alive = [...hint.labels].filter(([, l]) => l.startsWith(hint.typed));
      if (alive.length === 1 && alive[0][1] === hint.typed) { hint = null; fn(alive[0][0]); }
      else if (!alive.length) hint = null;
    }
    paint();
  }

  // ---------- busca ----------
  function searchFor(query) {
    const items = everything().map((id) => ({ id, name: m.entity(d, id).name }));
    search = { query, ...flash(items, query, current) };
    const none = query && !search.hits.size;
    msg(`/${query}${none ? '   nenhum bloco' : ''}`, !!none);
    paint();
  }
  function searchKey(key) {
    const leave = (id) => { search = null; msg(); if (id) go(id); else paint(); };
    if (key === 'Escape' || (key === 'Backspace' && !search.query)) return leave();
    if (key === 'Enter') return leave(search.order[0]);
    const hit = [...search.labels].find(([, l]) => l === key);
    if (hit) return leave(hit[0]);
    if (key === 'Backspace') searchFor(search.query.slice(0, -1));
    else if (key.length === 1) searchFor(search.query + key);
  }

  // ---------- INSERT ----------
  function startInsert(options) {
    insert = options;
    setMode('INSERT');
    ui.insert.value = options.value ?? '';
    ui.insert.placeholder = options.placeholder;
    ui.insert.hidden = false;
    placeInsert();
    ui.insert.focus();
    if (options.value) ui.insert.setSelectionRange(options.value.length, options.value.length);
    draw();
  }
  function endInsert(chain = false) {
    const { done, next } = insert, value = ui.insert.value.trim();
    insert = null;
    ui.insert.hidden = true;
    ui.insert.blur();
    setMode('NORMAL');
    done(value);
    if (chain && next && value) newBlock('after');
    showWaiting();
  }
  function placeInsert() {
    if (!insert) return;
    const p = result.pos[insert.at];
    const w = Math.max(p && !isGroup(insert.at) ? p.w * view.k : 0, 190), height = 44;
    const cx = p ? (p.x + p.w / 2) * view.k + view.x : stage.clientWidth / 2;
    const cy = p ? (isGroup(insert.at) ? p.y + 21 : p.y + p.h / 2) * view.k + view.y : stage.clientHeight / 2;
    Object.assign(ui.insert.style, { width: `${w}px`, height: `${height}px`, left: `${cx - w / 2}px`, top: `${cy - height / 2}px` });
  }
  ui.insert.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); endInsert(e.key === 'Tab'); }
  });
  ui.insert.addEventListener('blur', () => { if (insert && document.hasFocus()) endInsert(); });

  function newBlock(where) {
    const before = copy(state()), from = current && m.entity(d, current);
    const build = (name) => {
      const group = !from || where === 'loose' ? null : (isGroup(from.id) ? from.parent : from.group);
      const { id } = m.addNode(d, { name, group });
      if (from && where === 'after') m.connect(d, from.id, id);
      if (from && where === 'before') m.connect(d, id, from.id);
      return id;
    };
    current = build('');
    startInsert({
      at: current, placeholder: 'nome do bloco', next: true,
      done(name) {
        ({ d, current } = copy(before)); // o bloco sem nome era só um rascunho
        if (name) commit(() => build(name));
        else draw();
      },
    });
  }

  function rename() {
    const x = m.entity(d, current);
    if (!x) return;
    startInsert({
      at: current, value: x.name.replace(/\n/g, ' '), placeholder: 'nome',
      done(name) { commit(() => { if (name && name !== x.name.replace(/\n/g, ' ')) m.entity(d, x.id).name = name; }); },
    });
  }

  // ---------- linha rápida ----------
  function openLine() {
    setMode('LINHA');
    ui.line.hidden = false;
    ui.cmd.value = '';
    tab = null;
    ui.cmd.focus();
    suggest();
    paint();
  }
  function closeLine() {
    setMode('NORMAL');
    ui.line.hidden = true;
    ui.suggestions.hidden = true;
    ui.cmd.blur();
    paint();
    showWaiting();
  }
  const names = () => [...d.nodes, ...d.groups].map((x) => x.name).filter((n) => !n.includes('\n'));
  function suggest() {
    const list = (tab ?? { list: complete(ui.cmd.value, names()).options }).list.slice(0, 12);
    ui.suggestions.replaceChildren(...list.map((name, i) => h('span', { class: tab?.index === i ? 'on' : '' }, name)));
    ui.suggestions.hidden = !list.length;
  }
  function runLine() {
    const text = ui.cmd.value;
    if (!text.trim()) return closeLine();
    const parsed = parseLine(text, current !== null);
    if (parsed.error) return msg(parsed.error, true);
    msg();
    if (parsed.command) {
      closeLine();
      return parsed.command === 'w' ? onSave() : onHome();
    }
    commit(() => applyLine(d, parsed, { current, order: near() }));
    ui.cmd.value = '';
    tab = null;
    suggest();
  }
  ui.cmd.addEventListener('input', () => { tab = null; msg(); suggest(); });
  ui.cmd.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); msg(); closeLine(); }
    else if (e.key === 'Enter') { e.preventDefault(); runLine(); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      if (!tab) {
        const { prefix, options: list } = complete(ui.cmd.value, names());
        if (!list.length) return;
        tab = { prefix, list: list.slice(0, 12), index: e.shiftKey ? 0 : -1 };
      }
      const { list } = tab;
      tab.index = (tab.index + (e.shiftKey ? -1 : 1) + list.length) % list.length;
      ui.cmd.value = tab.prefix + list[tab.index];
      suggest();
    }
  });

  async function copyText() {
    const text = options.source ?? serialize(d);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = h('textarea', {});
      area.value = text;
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (!ok) return msg('não consegui copiar', true);
    }
    msg('Mermaid copiado');
  }

  // ---------- perguntas ----------
  /** Mostra a pergunta guardada, se ninguém estiver no meio de uma digitação. */
  function showWaiting() {
    if (!waiting || insert || mode === 'LINHA' || hint || search) return;
    question = { ...waiting, chosen: null };
    waiting = null;
    write(question.text, true);
    paint();
  }
  /** A letra escolhe e o Enter confirma, para uma tecla solta nunca decidir nada. */
  function questionKey(key) {
    const { text, answers, chosen } = question;
    if (key === 'Enter' && chosen) {
      question = null;
      msg();
      return answers[chosen]();
    }
    question.chosen = Object.hasOwn(answers, key) ? key : null;
    write(question.chosen ? `${key}: Enter confirma, Esc volta` : text, true);
  }

  // ---------- ações ----------
  const others = () => near().filter((id) => id !== current);
  const ACTIONS = {
    left: () => move('h'), down: () => move('j'), up: () => move('k'), right: () => move('l'),
    jump: () => ask(others(), go),
    search: () => { if (d.nodes.length) searchFor(''); },
    zoomIn: () => { zoom *= 1.15; paint(); }, zoomOut: () => { zoom /= 1.15; paint(); }, zoomReset: () => { zoom = 1; paint(); },
    escape: () => { setMode('NORMAL'); paint(); },
    help: () => { ui.help.hidden = false; },
    line: openLine,
    newAfter: () => newBlock('after'), newBefore: () => newBlock('before'), newLoose: () => newBlock('loose'),
    rename,
    connect: () => current && ask(others().filter((id) => !m.ancestors(d, id).includes(current) && !m.ancestors(d, current).includes(id)),
      (id) => commit(() => { m.connectOneWay(d, current, id); })),
    disconnect: () => ask(m.neighbors(d, current), (id) => commit(() => m.disconnect(d, current, id)), true),
    dash: () => ask(m.neighbors(d, current), (id) => commit(() => {
      const edges = m.edgesBetween(d, current, id), dashed = !edges[0].dashed;
      edges.forEach((e) => { e.dashed = dashed; });
    }), true),
    twoWay: () => ask(m.neighbors(d, current), (id) => commit(() => m.toggleTwoWay(d, current, id)), true),
    edgeLabel: () => ask(m.neighbors(d, current), (id) => {
      const edges = m.edgesBetween(d, current, id), edge = edges.find((e) => e.from === current) ?? edges[0];
      startInsert({ at: id, value: edge.label, placeholder: 'texto da seta', done(text) { commit(() => { edge.label = text; }); } });
    }, true),
    shape: () => {
      const n = m.findNode(d, current), all = ['box', 'db', 'round', 'diamond'];
      if (n) commit(() => { n.shape = all[(all.indexOf(n.shape) + 1) % all.length]; });
    },
    remove: () => current && commit(() => {
      if (!isGroup(current)) return m.removeNodes(d, [current]);
      const [first] = m.leaves(d, current);
      m.removeGroup(d, current);
      return first;
    }),
    undo: () => restore(history.undo(state()), 'nada para desfazer'),
    redo: () => restore(history.redo(state()), 'nada para refazer'),
    visual: () => { if (!current) return; setMode('VISUAL'); go(current); },
    toggle: () => {
      const ids = isGroup(current) ? m.leaves(d, current) : [current], has = ids.every((id) => selected.has(id));
      ids.forEach((id) => (has ? selected.delete(id) : selected.add(id)));
      paint();
    },
    removeSelected: () => {
      const ids = [...selected];
      setMode('NORMAL');
      if (ids.length) commit(() => m.removeNodes(d, ids)); else paint();
    },
    group: () => {
      const ids = mode === 'VISUAL' ? [...selected] : !current ? [] : isGroup(current) ? m.leaves(d, current) : [current];
      if (!ids.length) return;
      startInsert({ at: current, placeholder: 'nome do grupo', done(name) { commit(() => { if (name) m.makeGroup(d, ids, name); }); } });
    },
    ungroup: () => {
      const group = isGroup(current) ? current : m.ancestors(d, current).at(-1);
      if (!group) return msg('este bloco não está num grupo', true);
      commit(() => { const [first] = m.leaves(d, group); m.removeGroup(d, group); return current === group ? first : current; });
    },
    outer: () => { const group = m.ancestors(d, current).at(-1); if (group) go(group); else msg('este bloco não está num grupo', true); },
    inner: () => { if (isGroup(current)) go(m.leaves(d, current)[0]); },
    rotate: () => commit(() => { d.dir = d.dir === 'LR' ? 'TD' : 'LR'; }),
    copy: copyText,
    home: () => onHome(),
  };

  // ---------- teclado ----------
  function onKey(e) {
    if (e.isComposing) return;
    if (insert) return ui.insert.focus(); // a janela perdeu o foco no meio da digitação
    if (mode === 'LINHA') return ui.cmd.focus();
    if (!ui.help.hidden) {
      if (['Escape', '?', 'q', 'Enter'].includes(e.key)) { e.preventDefault(); ui.help.hidden = true; }
      return;
    }
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey || e.getModifierState('AltGraph');
    if (question || hint || search) {
      if (!plain || /^(Dead|Shift|Control|Alt|AltGraph|Meta|CapsLock|Tab|F\d+)$/.test(e.key)) return;
      e.preventDefault();
      if (question) return questionKey(e.key);
      if (hint) hintKey(e.key); else searchKey(e.key);
      return showWaiting();
    }
    const got = (mode === 'VISUAL' ? visualKeys : normalKeys).feed(e);
    if (!got) { if (plain && e.key.length === 1) msg(); return; }
    e.preventDefault();
    if (got.pending) return msg(got.pending.replace(/ /g, '␣'));
    msg();
    if (options.readOnly && READ_ONLY.has(got.action)) return msg('somente leitura', true);
    ACTIONS[got.action]();
  }
  const onResize = () => paint();
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  setMode('NORMAL');

  return {
    /** Mostra um desenho. options: { title, readOnly, reason, unknown, source, keep } */
    open(diagram, opts = {}) {
      const last = opts.keep ? current : null;
      d = diagram;
      options = opts;
      current = (last && m.entity(d, last)?.id) ?? d.nodes[0]?.id ?? null;
      history = new m.History();
      insert = hint = search = question = waiting = null;
      ui.insert.hidden = ui.line.hidden = ui.suggestions.hidden = true;
      setMode('NORMAL');
      msg();
      ui.title.textContent = opts.title ?? '';
      ui.notice.hidden = !opts.readOnly;
      if (opts.readOnly) {
        ui.notice.replaceChildren(h('p', {}, `Somente leitura: ${opts.reason ?? 'o app não entende estas linhas e não quer apagá-las.'}`),
          h('pre', {}, (opts.unknown ?? []).map((u) => `${u.line}: ${u.text}`).join('\n')));
      }
      return draw();
    },
    /** Pergunta no rodapé, quando a digitação em andamento terminar. answers: { tecla: função }. */
    ask(text, answers) {
      question = null;
      waiting = { text: `${text} (e Enter)`, answers };
      showWaiting();
    },
    redraw: draw,
    get diagram() { return d; },
    get current() { return current; },
    get mode() { return mode; },
    get settled() { return runs === finished; },
    get busy() { return !!(insert || question || waiting || mode === 'LINHA'); },
    msg, setStatus,
    destroy() {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      root.replaceChildren();
    },
  };
}
