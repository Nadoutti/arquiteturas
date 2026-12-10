// Importa diagramas Mermaid de arquivos .md e .mmd. Copia: os arquivos de origem nunca mudam.
import { api } from './api.js';
import { extractBlocks, parse, serialize } from './mermaid.js';
import { h } from './ui.js';

const cleanName = (s) => {
  const name = s.replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').slice(0, 120).replace(/^[. ]+|[. ]+$/g, '') || 'desenho';
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name.split('.')[0]) ? `${name}_` : name;
};

/** files: [{ path, text }]; existing: nomes já usados → [{ name, diagram, unknown, supported }] */
export function candidates(files, existing) {
  const used = new Set(existing.map((n) => n.toLowerCase()));
  const unique = (base) => {
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    used.add(name.toLowerCase());
    return name;
  };
  return files.flatMap(({ path, text }) => {
    const file = path.split(/[\\/]/).at(-1).replace(/\.\w+$/, '');
    return extractBlocks(text, path).map((block) => {
      const { diagram, kind, unknown } = parse(block.text);
      return { name: unique(cleanName(block.title ? `${file} - ${block.title}` : file)), diagram, unknown, supported: kind !== 'unsupported' };
    });
  });
}

/** folder: pasta de destino; existing: nomes nela; onDone(aviso | null) ao terminar ou cancelar. */
export function openImport(root, { folder, existing, onDone }) {
  const input = h('input', { id: 'import-path', autocomplete: 'off', spellcheck: false, 'aria-label': 'Arquivo ou pasta' });
  const note = h('p', { id: 'import-msg' }), list = h('div', { id: 'choices' });
  const hint = h('p', { class: 'hint' }, h('kbd', {}, 'Tab'), ' completa · ', h('kbd', {}, 'Enter'), ' procura · ', h('kbd', {}, 'Esc'), ' cancela');
  const panel = h('div', { id: 'import', tabindex: '-1' }, h('div', {}, h('h3', {}, `Importar para ${folder ? `"${folder}"` : '"Sem pasta"'}`), input, hint, note, list));
  let items = null, marked = new Set(), at = 0, tab = null, busy = false;

  const close = (message = null) => { panel.remove(); onDone(message); };
  const say = (text) => { note.textContent = text; };

  function paint() {
    list.replaceChildren(...items.map((c, i) => h('div', { class: `choice${i === at ? ' current' : ''}${c.supported ? '' : ' off'}` },
      h('span', {}, c.supported ? (marked.has(i) ? '[x] ' : '[ ] ') : '[-] ', c.name),
      c.supported ? null : h('small', {}, 'tipo não suportado'),
      c.supported && c.unknown.length ? h('small', {}, 'estas linhas ficam de fora:') : null,
      c.supported && c.unknown.length ? h('pre', {}, c.unknown.map((u) => `${u.line}: ${u.text}`).join('\n')) : null)));
    list.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
  }

  async function search() {
    say('');
    try {
      const { files } = await api.importFrom(input.value.trim());
      items = candidates(files, existing);
    } catch (err) {
      items = null;
      return say(err.status === 404 ? 'não encontrei esse arquivo ou pasta'
        : err.status === 400 ? 'só dá para importar .md e .mmd de dentro da sua pasta pessoal' : 'o servidor está fora do ar');
    }
    if (!items.length) { items = null; return say('nenhum diagrama Mermaid aqui'); }
    marked = new Set(items.flatMap((c, i) => (c.supported ? [i] : [])));
    at = 0;
    input.disabled = true;
    hint.replaceChildren(h('kbd', {}, 'j'), ' ', h('kbd', {}, 'k'), ' anda · ', h('kbd', {}, 'Espaço'), ' marca · ', h('kbd', {}, 'Enter'), ' importa · ', h('kbd', {}, 'Esc'), ' cancela');
    paint();
    panel.focus();
  }

  async function complete(back) {
    if (!tab) {
      const base = input.value, { options } = await api.complete(base).catch(() => ({ options: [] }));
      if (!options.length || input.value !== base) return;
      tab = { options, i: back ? 0 : -1 };
    }
    tab.i = (tab.i + (back ? -1 : 1) + tab.options.length) % tab.options.length;
    input.value = tab.options[tab.i];
    if (tab.options.length === 1) tab = null; // só havia uma: o próximo Tab entra nela
  }

  async function bring() {
    let done = 0;
    for (const i of [...marked].sort((a, b) => a - b)) {
      const { name, diagram } = items[i];
      try {
        await api.write(folder ? `${folder}/${name}` : name, serialize(diagram), null);
        done++;
      } catch (err) {
        return close(`importei ${done}; "${name}" falhou: ${err.message}`);
      }
    }
    close(done === 1 ? '1 desenho importado' : `${done} desenhos importados`);
  }

  input.addEventListener('input', () => { tab = null; say(''); });
  panel.addEventListener('keydown', async (e) => {
    e.stopPropagation();
    if (e.isComposing || busy) return;
    if (e.key === 'Escape') { e.preventDefault(); return close(); }
    if (!['Enter', 'Tab', ' ', 'j', 'k', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    if (!items && e.key !== 'Enter' && e.key !== 'Tab') return;
    e.preventDefault();
    busy = true;
    if (!items) await (e.key === 'Tab' ? complete(e.shiftKey) : search());
    else if (e.key === 'Enter') await bring();
    else if (e.key === ' ') {
      if (items[at].supported) { if (!marked.delete(at)) marked.add(at); }
      paint();
    } else {
      at = Math.max(0, Math.min(items.length - 1, at + (e.key === 'j' || e.key === 'ArrowDown' ? 1 : -1)));
      paint();
    }
    busy = false;
  });

  root.append(panel);
  input.value = '~/';
  input.focus();
}
