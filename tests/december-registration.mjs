import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerHooks} from 'node:module';
import {readRegistration, saveRegistration} from '../netlify/lib/december-registration.mjs';

const UBBO = '28/12 · UBBO · Pista de gelo com apoio de rena e rampa de gelo · 17 €';
const CINEMA = '29/12 · Cinema · 15 € · filme e pipocas';
const PLANETARIO = '30/12 · Planetário - Fantasma do Universo · 8 €';
function memoryStore() {
  const entries = new Map();
  return {
    entries,
    async get(key) { return entries.has(key) ? structuredClone(entries.get(key)) : null; },
    async setJSON(key, value, options = {}) {
      if (options.onlyIfNew && entries.has(key)) return {modified: false};
      entries.set(key, structuredClone(value));
      return {modified: true};
    },
    async list({prefix}) { return {blobs: [...entries.keys()].filter(key => key.startsWith(prefix)).map(key => ({key}))}; }
  };
}
const candidate = (atividades, fields = {}) => ({
  reference: 'NAT26-12345678', participante: 'Participante de teste',
  responsavel: 'Responsável de teste', email: 'familia@example.com', telefone: '910000000',
  atividades, filme_cinema: null, createdAt: '2026-12-01T10:00:00.000Z',
  status: 'Pedido recebido, vaga por confirmar', ...fields
});

test('new registration is saved once and verified', async () => {
  const store = memoryStore();
  const result = await saveRegistration(store, 'test', candidate([UBBO]));
  assert.equal(result.created, true);
  assert.equal(result.updated, false);
  assert.deepEqual(result.record.atividades, [UBBO]);
  assert.equal(store.entries.size, 1);
});

test('adding cinema preserves the original reference, activities, contacts and record', async () => {
  const store = memoryStore();
  const original = candidate([UBBO]);
  await saveRegistration(store, 'test', original);
  const result = await saveRegistration(store, 'test', candidate([CINEMA], {
    reference: 'NAT26-99999999', filme_cinema: 'Hexe – Reino da Magia', telefone: '919999999'
  }));
  assert.equal(result.created, false);
  assert.equal(result.updated, true);
  assert.equal(result.record.reference, original.reference);
  assert.equal(result.record.telefone, original.telefone);
  assert.deepEqual(result.record.atividades, [UBBO, CINEMA]);
  assert.equal(result.record.filme_cinema, 'Hexe – Reino da Magia');
  assert.deepEqual(store.entries.get('inscricoes/test'), original);
  assert.deepEqual((await readRegistration(store, 'test')).atividades, [UBBO, CINEMA]);
});

test('repeating selected activities creates no new registration or amendment', async () => {
  const store = memoryStore();
  await saveRegistration(store, 'test', candidate([UBBO]));
  await saveRegistration(store, 'test', candidate([CINEMA], {filme_cinema: 'Angry Birds'}));
  const count = store.entries.size;
  const result = await saveRegistration(store, 'test', candidate([CINEMA], {filme_cinema: 'Angry Birds'}));
  assert.equal(result.updated, false);
  assert.equal(store.entries.size, count);
  assert.deepEqual(result.record.atividades, [UBBO, CINEMA]);
});

test('concurrent additional selections are both retained', async () => {
  const store = memoryStore();
  await saveRegistration(store, 'test', candidate([UBBO]));
  await Promise.all([
    saveRegistration(store, 'test', candidate([CINEMA], {filme_cinema: 'Angry Birds'})),
    saveRegistration(store, 'test', candidate([PLANETARIO]))
  ]);
  const saved = await readRegistration(store, 'test');
  assert.deepEqual(new Set(saved.atividades), new Set([UBBO, CINEMA, PLANETARIO]));
  assert.equal([...store.entries.keys()].filter(key => key.startsWith('inscricoes/')).length, 1);
});

test('concurrent first submissions share one participant reference and keep both choices', async () => {
  const store = memoryStore();
  const results = await Promise.all([
    saveRegistration(store, 'test', candidate([UBBO])),
    saveRegistration(store, 'test', candidate([PLANETARIO], {reference: 'NAT26-99999999'}))
  ]);
  assert.equal(results[0].record.reference, results[1].record.reference);
  assert.deepEqual(new Set((await readRegistration(store, 'test')).atividades), new Set([UBBO, PLANETARIO]));
});

test('old cinema label and new cinema label remain a single activity', async () => {
  const store = memoryStore();
  await saveRegistration(store, 'test', candidate(['29/12 · Cinema · Valor por confirmar'], {filme_cinema: 'Por escolher'}));
  await saveRegistration(store, 'test', candidate([CINEMA], {filme_cinema: 'Hexe – Reino da Magia'}));
  const saved = await readRegistration(store, 'test');
  assert.deepEqual(saved.atividades, [CINEMA]);
  assert.equal(saved.filme_cinema, 'Hexe – Reino da Magia');
});

test('failed amendment persistence cannot report success', async () => {
  const store = memoryStore();
  await saveRegistration(store, 'test', candidate([UBBO]));
  store.setJSON = async () => ({modified: false});
  await assert.rejects(saveRegistration(store, 'test', candidate([PLANETARIO])), /não verificadas/);
  assert.deepEqual((await readRegistration(store, 'test')).atividades, [UBBO]);
});

test('HTTP handler distinguishes added choices from an unchanged repeat and preserves validation', async () => {
  const store = memoryStore();
  globalThis.decemberTestStore = store;
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '@netlify/blobs') return {url: 'data:text/javascript,export const getStore = () => globalThis.decemberTestStore;', shortCircuit: true};
      return next(specifier, context);
    }
  });
  const {default: handler} = await import('../netlify/functions/atividades-dezembro.mjs');
  const previousFetch = globalThis.fetch;
  const forwarded = [];
  globalThis.fetch = async (url, options) => {
    forwarded.push(new URLSearchParams(options.body));
    return new Response('', {status: 200});
  };
  try {
    const body = {...candidate([UBBO]), dados: 'sim'};
    const submit = input => handler(new Request('https://example.com/api/atividades-dezembro', {
      method: 'POST', headers: {'content-type': 'application/json', origin: 'https://example.com'}, body: JSON.stringify(input)
    }));
    const first = await (await submit(body)).json();
    const additional = {...body, atividades: [CINEMA], filme_cinema: 'Angry Birds'};
    const second = await (await submit(additional)).json();
    assert.equal(second.updated, true);
    assert.equal(second.alreadyRegistered, true);
    assert.equal(second.reference, first.reference);
    assert.equal(second.proof, first.proof);
    const repeat = await (await submit(additional)).json();
    assert.equal(repeat.updated, false);
    assert.equal(forwarded.length, 2);
    assert.equal(forwarded[1].get('tipo_pedido'), 'atualizacao');
    assert.deepEqual(forwarded[1].getAll('atividades'), [UBBO, CINEMA]);
    assert.equal((await submit({...additional, filme_cinema: ''})).status, 422);
    assert.equal((await submit({...body, dados: ''})).status, 422);
    const verified = await handler(new Request('https://example.com/api/atividades-dezembro?ref=' + first.reference + '&proof=' + first.proof));
    assert.deepEqual(await verified.json(), {verified: true, reference: first.reference});
  } finally {
    globalThis.fetch = previousFetch;
    delete globalThis.decemberTestStore;
    hook.deregister();
  }
});
