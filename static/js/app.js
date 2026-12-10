// Troca de telas pelo endereço: #/ é a página inicial e #/d/<caminho> abre um desenho.
import { api } from './api.js';
import { createEditor } from './editor.js';
import { createHome } from './home.js';
import { parse, serialize } from './mermaid.js';
import { Autosave } from './store.js';
import { applyTheme, parseTheme } from './theme.js';

const root = document.querySelector('#app');
const app = (window.arquiteturas = { editor: null }); // exposto para os testes e para depurar
let save = null;    // Autosave do desenho aberto
let home = null;    // a página inicial, se aberta
let notice = '';    // aviso a mostrar na página inicial
let themeText = null;
let visits = 0;     // para descartar uma troca de tela que ficou velha

const goHome = () => { location.hash = '#/'; };
const openPath = (path) => { location.hash = `#/d/${encodeURIComponent(path)}`; };

const backupOf = (path) => {
  const key = `backup:${path}`;
  return {
    get() { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
    set(value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem espaço: segue sem backup */ } },
    clear() { localStorage.removeItem(key); },
  };
};

/** Lê o tema.txt; se ele mudou, aplica. Devolve um aviso se houver linhas erradas. */
async function loadTheme() {
  try {
    const { text } = await api.theme();
    if (text === themeText) return '';
    themeText = text;
    const { values, errors } = parseTheme(text);
    applyTheme(values);
    app.editor?.redraw(); // a fonte pode ter mudado o tamanho dos blocos
    return errors.length ? `tema.txt: não entendi a linha ${errors.join(', ')}` : '';
  } catch {
    return '';
  }
}

async function leave() {
  if (save) { const old = save; save = null; await old.flush(); old.stop(); }
  app.editor?.destroy();
  app.editor = null;
  home?.destroy();
  home = null;
}

function onState(state) {
  const { editor } = app;
  if (!editor) return;
  if (state === 'saved') editor.setStatus('salvo');
  else if (state === 'saving') editor.setStatus('salvando');
  else if (state === 'error') editor.setStatus('não salvo, tentando de novo', true);
  else askConflict(state.conflict);
}

function askConflict({ text }) {
  app.editor.setStatus('não salvo', true);
  if (text === null) {
    app.editor.ask('o arquivo foi apagado fora do app: k recria, r volta ao início', {
      k: () => { save.change(serialize(app.editor.diagram)); save.resolve('keep'); },
      r: async () => { await save.resolve('reload'); goHome(); },
    });
  } else {
    app.editor.ask('o arquivo mudou fora do app: r recarrega do disco, k mantém o daqui', {
      k: () => save.resolve('keep'),
      r: async () => { await save.resolve('reload'); reload(); },
    });
  }
}

/** Mostra um texto no editor; devolve se pode ser editado. */
function show(path, text, keep = false) {
  const { diagram, kind, unknown } = parse(text);
  const readOnly = kind !== 'flowchart' || unknown.length > 0;
  app.editor.open(diagram, {
    title: path, readOnly, unknown, keep,
    source: readOnly ? text : undefined,
    reason: kind === 'state' ? 'é um diagrama de estados. Na página inicial, use I para importá-lo como desenho.'
      : kind === 'unsupported' ? 'o app ainda não abre este tipo de diagrama.' : undefined,
  });
  return !readOnly;
}

/** Lê o disco de novo, se o desenho aberto não tiver nada a salvar. */
async function reload({ onlyIfChanged = false } = {}) {
  const mine = save;
  try {
    const { text, hash } = await api.read(mine.path);
    if (save !== mine || mine.pending || (onlyIfChanged && (app.editor.busy || hash === mine.hash))) return;
    mine.hash = hash;
    show(mine.path, text, true);
    app.editor.setStatus('salvo');
  } catch (err) {
    if (err.status === 404 && save === mine && !app.editor.busy) askConflict({ text: null });
    else if (err.status === 415) goHome();
  }
}

async function openDrawing(path, visit) {
  const backup = backupOf(path), kept = backup.get();
  let disk;
  try {
    disk = await api.read(path);
  } catch (err) {
    if (visit !== visits) return;
    if (err.status === 0) return setTimeout(() => visit === visits && route(), 1000);
    if (err.status !== 404 || !kept) {
      notice = `não consegui abrir "${path}": ${err.status === 415 ? 'o arquivo não é texto UTF-8' : 'o arquivo não existe'}`;
      return goHome();
    }
    disk = { text: null, hash: null };
  }
  if (visit !== visits) return;

  app.editor = createEditor(root, {
    onChange: (d) => save.change(serialize(d)),
    onSave: () => save.flush(),
    onHome: goHome,
  });
  document.title = path;
  save = new Autosave({
    path, hash: disk.hash, backup, onState,
    put: (p, text, hash) => api.write(p, text, hash),
  });
  const editable = show(path, disk.text ?? kept.text);
  app.editor.setStatus('salvo');
  if (!editable || !kept) return;

  const recover = () => { show(path, kept.text); save.change(kept.text); };
  if (kept.text === disk.text) backup.clear();
  else if (kept.hash === disk.hash) recover();
  else {
    const gone = disk.text === null;
    app.editor.ask(`há uma versão não salva deste desenho: k recupera, r ${gone ? 'descarta' : 'fica com a do disco'}`, {
      k: recover,
      r: () => { backup.clear(); if (gone) goHome(); },
    });
  }
}

async function route() {
  const visit = ++visits;
  await leave();
  if (visit !== visits) return;
  let path = null;
  try { path = decodeURIComponent(location.hash).match(/^#\/d\/(.+)$/s)?.[1] ?? null; } catch { /* endereço inválido */ }
  if (path) return openDrawing(path, visit);
  document.title = 'Arquiteturas';
  home = createHome(root, { onOpen: openPath, notice });
  notice = '';
}

window.addEventListener('hashchange', route);
window.addEventListener('focus', async () => {
  const warning = await loadTheme();
  if (warning) (app.editor ?? home)?.msg(warning, true);
});
window.addEventListener('focus', () => { if (save && !save.pending && !app.editor.busy) reload({ onlyIfChanged: true }); });
window.addEventListener('pagehide', () => {
  if (save?.pending && save.text !== null) api.write(save.path, save.text, save.hash, { keepalive: true }).catch(() => {});
});
navigator.serviceWorker?.register('/sw.js').catch(() => {});
notice = await loadTheme();
await route();
if (notice) app.editor?.msg(notice, true);
