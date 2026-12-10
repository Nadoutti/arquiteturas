import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Autosave } from '../../static/js/store.js';

const eq = assert.deepEqual;
const idle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

/** replies: função chamada a cada put. Devolve o autosave e o que aconteceu. */
function setup(t, reply = (n) => ({ hash: `h${n}` })) {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const puts = [], states = [], store = { value: null };
  const save = new Autosave({
    path: 'p', hash: 'h0',
    put: async (path, text, hash) => { puts.push([text, hash]); return reply(puts.length); },
    backup: { set: (v) => { store.value = v; }, clear: () => { store.value = null; } },
    onState: (s) => states.push(s),
  });
  const wait = async (ms) => { mock.timers.tick(ms); await idle(); };
  return { save, puts, states, store, wait };
}

test('junta mudanças próximas', async (t) => {
  const { save, puts, states, wait } = setup(t);
  for (const text of ['a', 'b', 'c']) { save.change(text); await wait(100); }
  eq(puts, []);
  await wait(500);
  eq(puts, [['c', 'h0']]);
  eq(states.at(-1), 'saved');
  assert.equal(save.pending, false);
});

test('mudança durante a gravação é salva depois, sem conflito consigo', async (t) => {
  let release;
  const { save, puts, wait } = setup(t, (n) => (n === 1 ? new Promise((r) => { release = () => r({ hash: 'h1' }); }) : { hash: 'h2' }));
  save.change('a'); await wait(500);
  save.change('b'); await wait(500);
  eq(puts.length, 1);
  release(); await idle(); await wait(500);
  eq(puts, [['a', 'h0'], ['b', 'h1']]);
  assert.equal(save.pending, false);
});

test('flush grava já e espera terminar', async (t) => {
  const { save, puts } = setup(t);
  save.change('a');
  await save.flush();
  eq(puts, [['a', 'h0']]);
  await save.flush();
  eq(puts.length, 1);
});

test('flush espera uma gravação em andamento', async (t) => {
  let release;
  const { save, puts, wait } = setup(t, (n) => (n === 1 ? new Promise((r) => { release = () => r({ hash: 'h1' }); }) : { hash: 'h2' }));
  save.change('a'); await wait(500);
  save.change('b');
  const done = save.flush();
  release(); await done;
  eq(puts.map(([text]) => text), ['a', 'b']);
});

test('erro tenta de novo e guarda o backup', async (t) => {
  const { save, puts, states, store, wait } = setup(t, (n) => { if (n === 1) throw Object.assign(new Error(), { status: 0 }); return { hash: 'h9' }; });
  save.change('a'); await wait(500);
  eq([states.at(-1), store.value], ['error', { text: 'a', hash: 'h0' }]);
  assert.equal(save.pending, true);
  await wait(2000);
  eq([puts.length, states.at(-1), store.value], [2, 'saved', null]);
});

test('backup é gravado na hora', (t) => {
  const { save, store } = setup(t);
  save.change('a');
  eq(store.value, { text: 'a', hash: 'h0' });
});

const conflict = (n) => { if (n === 1) throw Object.assign(new Error(), { status: 409, body: { text: 'disco', hash: 'hd' } }); return { hash: 'h9' }; };

test('conflito pausa até ser resolvido; keep usa o hash do disco', async (t) => {
  const { save, puts, states, wait } = setup(t, conflict);
  save.change('a'); await wait(500);
  eq(states.at(-1), { conflict: { text: 'disco', hash: 'hd' } });
  save.change('b'); await wait(5000); await save.flush();
  eq(puts.length, 1);
  await save.resolve('keep');
  eq(puts[1], ['b', 'hd']);
});

test('reload descarta a versão do app', async (t) => {
  const { save, puts, store, wait } = setup(t, conflict);
  save.change('a'); await wait(500);
  await save.resolve('reload'); await wait(5000);
  eq([puts.length, store.value, save.pending], [1, null, false]);
});

test('resposta perdida não vira conflito consigo mesmo', async (t) => {
  const { save, states, puts, wait } = setup(t, (n) => {
    if (n === 1) throw Object.assign(new Error(), { status: 0 });
    throw Object.assign(new Error(), { status: 409, body: { text: 'a', hash: 'h1' } });
  });
  save.change('a'); await wait(500); await wait(2000);
  eq([states.at(-1), save.hash, puts.length, save.pending], ['saved', 'h1', 2, false]);
});
