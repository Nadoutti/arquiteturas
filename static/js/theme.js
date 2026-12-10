// Tema: lê o tema.txt e aplica como variáveis do CSS.

export const DEFAULTS = {
  fundo: '#16161d', painel: '#1f1f29', 'painel-2': '#282836', borda: '#33334a',
  texto: '#e8e6e3', 'texto-fraco': '#9a98a6', seta: '#6b6a7a',
  destaque: '#f2c14e', 'texto-destaque': '#1a1a1a', selecao: '#5cc98a', visual: '#7aa2f7', erro: '#ec6a6a',
  fonte: 'system-ui', 'fonte-mono': 'JetBrains Mono',
};

/** → { values, errors: [número da linha] }. O que faltar ou estiver errado fica no padrão. */
export function parseTheme(text) {
  const values = { ...DEFAULTS }, errors = [];
  text.replace(/^﻿/, '').split(/\r\n|\r|\n/).forEach((row, i) => {
    if (/^\s*(#|$)/.test(row)) return;
    const [, key, raw] = row.match(/^\s*([\w-]+)\s*=\s*(.*)$/) ?? [];
    const value = raw?.replace(/\s+#.*$/, '').trim();
    const valid = Object.hasOwn(DEFAULTS, key ?? '')
      && (key.startsWith('fonte') ? /^[\p{L}\p{N} ,_-]+$/u : /^#([0-9a-f]{3}|[0-9a-f]{6})$/i).test(value);
    if (valid) values[key] = value;
    else errors.push(i + 1);
  });
  return { values, errors };
}

export function isLight(color) {
  const hex = color.length === 4 ? color.replace(/[^#]/g, '$&$&') : color;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 140;
}

export function applyTheme(values) {
  const { style } = document.documentElement;
  for (const [key, value] of Object.entries(values)) {
    // nomes de fonte entre aspas, menos os genéricos
    const quoted = value.split(',').map((f) => f.trim()).map((f) => (/ |\d/.test(f) ? `"${f}"` : f)).join(', ');
    style.setProperty(`--${key}`, key.startsWith('fonte') ? quoted : value);
  }
  style.colorScheme = isLight(values.fundo) ? 'light' : 'dark';
}
