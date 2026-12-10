// Sequências de teclas no estilo do vim. Sem tela.

// teclas que sozinhas não são atalho nem cancelam uma sequência
const SILENT = /^(Dead|Process|Unidentified|Shift|Control|Alt|AltGraph|Meta|OS|CapsLock|NumLock|ScrollLock|Fn|Compose)$/;

/** Nome da tecla como nos atalhos ('a', 'Enter', 'Ctrl+r'); null se não interessa. */
export function keyName(e) {
  if (SILENT.test(e.key)) return null;
  if (e.getModifierState?.('AltGraph')) return e.key; // no Windows, AltGr também marca Ctrl e Alt
  if (e.altKey || e.metaKey) return `Alt+${e.key}`;
  return e.ctrlKey ? `Ctrl+${e.key}` : e.key;
}

/** bindings: { 'dd': 'delete', 'Ctrl+r': 'redo', ' ff': 'home' } */
export function createKeys(bindings) {
  const table = Object.entries(bindings).map(([keys, action]) =>
    [keys.match(/Ctrl\+.|Arrow[A-Z][a-z]+|Enter|Escape|Backspace|Tab|./gs), action]);
  let typed = [];
  return {
    feed(e) {
      const name = keyName(e);
      if (name === null) return null;
      typed.push(name);
      const alive = table.filter(([keys]) => typed.every((k, i) => k === keys[i]));
      const exact = alive.find(([keys]) => keys.length === typed.length);
      if (!exact && alive.length) return { pending: typed.join('') };
      typed = [];
      return exact ? { action: exact[1] } : null;
    },
    reset() { typed = []; },
  };
}
