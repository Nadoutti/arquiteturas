import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeys } from '../../static/js/keys.js';

const eq = assert.deepEqual;
const BINDINGS = { h: 'left', dd: 'delete', gs: 'group', gr: 'rotate', ' ff': 'home', 'Ctrl+r': 'redo', '/': 'search', '?': 'help', ArrowLeft: 'left', Enter: 'enter', e: 'label' };
const key = (k, mods = {}) => ({ key: k, ctrlKey: false, altKey: false, metaKey: false, getModifierState: (m) => m === mods.state, ...mods });
const type = (keys, ...list) => list.map((k) => keys.feed(typeof k === 'string' ? key(k) : k));

test('tecla simples', () => eq(type(createKeys(BINDINGS), 'h', 'ArrowLeft', 'Enter', 'e'), ['left', 'left', 'enter', 'label'].map((action) => ({ action }))));

test('sequências', () => {
  const k = createKeys(BINDINGS);
  eq(type(k, 'd', 'd'), [{ pending: 'd' }, { action: 'delete' }]);
  eq(type(k, ' ', 'f', 'f').at(-1), { action: 'home' });
  eq(type(k, 'g', 'q', 'h'), [{ pending: 'g' }, null, { action: 'left' }]);
  k.feed(key('g')); k.reset();
  eq(type(k, 's'), [null]);
});

test('teclas mortas e modificadores sozinhos não mexem na sequência', () => {
  const k = createKeys(BINDINGS);
  eq(type(k, 'd', 'Dead', 'Shift', 'AltGraph', 'Control', 'CapsLock', 'd').at(-1), { action: 'delete' });
});

test('AltGr do ABNT2', () => {
  const k = createKeys(BINDINGS);
  eq(type(k, key('/', { state: 'AltGraph' }), key('?', { state: 'AltGraph', ctrlKey: true, altKey: true })), [{ action: 'search' }, { action: 'help' }]);
});

test('modificadores', () => {
  const k = createKeys(BINDINGS);
  eq(type(k, key('h', { ctrlKey: true }), key('h', { altKey: true }), key('h', { metaKey: true }), key('r', { ctrlKey: true })), [null, null, null, { action: 'redo' }]);
});
