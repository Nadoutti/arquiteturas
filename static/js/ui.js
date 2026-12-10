// Pequenos auxiliares de tela.

/** h('p', { class: 'x' }, 'texto', outroElemento) */
export function h(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'hidden' || k === 'spellcheck') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...children.filter((c) => c !== null && c !== undefined));
  return e;
}

/** sections: [[título, [[teclas, descrição]]]] */
export function helpPanel(sections) {
  return h('div', { id: 'help', hidden: true }, h('div', {}, ...sections.flatMap(([title, rows]) => [
    h('h3', {}, title),
    ...rows.map(([keys, text]) => h('p', {}, ...keys.split(' ').flatMap((k) => [h('kbd', {}, k), ' ']), text)),
  ])));
}
