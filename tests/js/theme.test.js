import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTheme, isLight, DEFAULTS } from '../../static/js/theme.js';

const eq = assert.deepEqual;
const file = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('vazio usa o padrão', () => eq(parseTheme(''), { values: DEFAULTS, errors: [] }));

test('cores e comentários', () => {
  const { values, errors } = parseTheme('# oi\n\nfundo=#abc\n  texto   =  #AABBCC   # comentário\ndestaque = #fff # x #000');
  eq([values.fundo, values.texto, values.destaque, values.borda, errors], ['#abc', '#AABBCC', '#fff', DEFAULTS.borda, []]);
});

test('linhas inválidas não atrapalham as outras', () => {
  const { values, errors } = parseTheme('fundo = vermelho\ntexto = #12\ncor = #fff\nborda #fff\nfundo =\nconstructor = #fff\npainel = #123');
  eq(errors, [1, 2, 3, 4, 5, 6]);
  eq([values.fundo, values.painel], [DEFAULTS.fundo, '#123']);
});

test('arquivo do Bloco de Notas', () => {
  eq(parseTheme('﻿fundo = #000\r\ntexto = #fff\r\n'), { values: { ...DEFAULTS, fundo: '#000', texto: '#fff' }, errors: [] });
});

test('fontes', () => {
  eq(parseTheme('fonte = JetBrains Mono, monospace').values.fonte, 'JetBrains Mono, monospace');
  eq(parseTheme('fonte = x; color: red\nfonte-mono = url(x)').errors, [1, 2]);
});

test('claro ou escuro', () => {
  eq(['#fbfaf7', '#fff', '#16161d', '#000'].map(isLight), [true, true, false, false]);
});

test('temas prontos', () => {
  eq(parseTheme(file('temas/estudos.txt')), { values: DEFAULTS, errors: [] });
  const claro = parseTheme(file('temas/estudos-claro.txt'));
  eq([claro.errors, claro.values.fundo, isLight(claro.values.fundo)], [[], '#fbfaf7', true]);
});

test('o CSS só usa cores do tema', () => {
  const css = file('static/style.css').replace(/:root \{[\s\S]*?\n\}/, '');
  eq(css.match(/#[0-9a-f]{3,8}\b(?=[;\s,)])/gi) ?? [], []);
  const declared = file('static/style.css').match(/--[\w-]+(?=:)/g);
  for (const key of Object.keys(DEFAULTS)) assert.ok(declared.includes(`--${key}`), key);
});
