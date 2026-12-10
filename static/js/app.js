// Troca de telas pelo endereço: #/d/<caminho> abre um desenho.
import { createEditor } from './editor.js';
import { parse } from './mermaid.js';

const root = document.querySelector('#app');
const app = (window.arquiteturas = { editor: null });

async function openDrawing(path) {
  const { text } = await (await fetch(`/api/drawing?path=${encodeURIComponent(path)}`)).json();
  const { diagram, unknown } = parse(text);
  app.editor?.destroy();
  app.editor = createEditor(root, {});
  app.editor.open(diagram, { title: path, readOnly: unknown.length > 0, unknown, source: unknown.length ? text : undefined });
}

function route() {
  const path = decodeURIComponent(location.hash).match(/^#\/d\/(.+)$/)?.[1];
  if (path) openDrawing(path);
}
window.addEventListener('hashchange', route);
route();
