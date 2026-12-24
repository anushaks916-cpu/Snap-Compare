import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db } from 'mongodb';
import { serpShopping } from '../src/shopping.js';
import {
  MemorySearchCache,
  MongoSearchCache,
  SEARCH_CACHE_MS,
  SearchQueue,
} from '../src/search-cache.js';
import type { ShoppingQuery } from '../../src/app/models/shopping.js';

const product = (model: string, changes: Partial<ShoppingQuery> = {}): ShoppingQuery => ({
  name: `Sony ${model}`,
  brand: 'Sony',
  model,
  variant: '',
  category: 'Headphones',
  specs: [],
  ...changes,
});
const listings = (model: string) => ({
  shopping_results: [
    {
      title: `Sony ${model} Headphones`,
      source: 'Store',
      price: '₹19,999',
      extracted_price: 19999,
      link: `https://example.com/products/${model}`,
      unused: 'x'.repeat(1000),
    },
  ],
});
const live = () => new AbortController().signal;
const pause = () => new Promise((resolve) => setTimeout(resolve, 10));
function slowProvider() {
  const state = { calls: 0, running: 0, peak: 0, aborted: 0, release: () => {} };
  const gate = new Promise<void>((resolve) => (state.release = resolve));
  const request = (async (input: URL, init: RequestInit) => {
    state.calls++;
    state.peak = Math.max(state.peak, ++state.running);
    try {
      await new Promise<void>((resolve, reject) => {
        void gate.then(resolve);
        init.signal!.addEventListener('abort', () => {
          state.aborted++;
          reject(init.signal!.reason);
        });
      });
    } finally {
      state.running--;
    }
    return new Response(JSON.stringify(listings(input.searchParams.get('q')!.split(' ')[1])));
  }) as unknown as typeof fetch;
  return { state, request };
}

test('shoppers searching together wait their turn instead of being refused', async () => {
  const { state, request } = slowProvider();
  const search = serpShopping('key', request);
  const pending = Array.from({ length: 10 }, (_, i) => search(product(`WH-${1000 + i}XM5`), live()));
  await pause();
  assert.equal(state.calls, 4);
  state.release();
  const results = await Promise.all(pending);
  assert.ok(results.every((result) => result.offers.length === 1));
  assert.equal(state.calls, 10);
  assert.equal(state.peak, 4);
});

test('identical simultaneous searches share one paid call', async () => {
  const { state, request } = slowProvider();
  const search = serpShopping('key', request);
  const leaving = new AbortController();
  const first = search(product('WH-1000XM5'), leaving.signal);
  const second = search(product('WH-1000XM5'), live());
  await pause();
  // One shopper closing the page must not cancel the other's search.
  leaving.abort();
  await assert.rejects(first, { code: 'SHOPPING_TIMEOUT' });
  state.release();
  assert.equal((await second).offers.length, 1);
  assert.equal(state.calls, 1);
  assert.equal(state.aborted, 0);
});

test('a search nobody is waiting for is cancelled, and a later one starts afresh', async () => {
  const { state, request } = slowProvider();
  const search = serpShopping('key', request);
  const leaving = new AbortController();
  const abandoned = search(product('WH-1000XM5'), leaving.signal);
  await pause();
  leaving.abort();
  await assert.rejects(abandoned);
  assert.equal(state.aborted, 1);
  state.release();
  assert.equal((await search(product('WH-1000XM5'), live())).offers.length, 1);
  assert.equal(state.calls, 2);
});

test('saved listings are reused after a restart and for the same search text', async () => {
  let calls = 0;
  const request = (async () => {
    calls++;
    return new Response(JSON.stringify(listings('WH-1000XM5')));
  }) as typeof fetch;
  const saved = new MemorySearchCache();
  const first = await serpShopping('key', request, saved)(product('WH-1000XM5'), live());
  const restarted = serpShopping('key', request, saved);
  const again = await restarted(product('WH-1000XM5'), live());
  assert.deepEqual(again, first); // Same original check time, so history gains no invented point.
  await restarted(product('WH-1000XM5', { variant: 'Black' }), live());
  assert.equal(calls, 1);
});

test('the queue is bounded and an abandoned wait frees its place', async () => {
  const queue = new SearchQueue(1, 1);
  let finish!: () => void;
  const running = queue.run(() => new Promise<void>((resolve) => (finish = resolve)), live());
  const leaving = new AbortController();
  const waiting = queue.run(async () => 'late', leaving.signal);
  await assert.rejects(queue.run(async () => 'extra', live()), { code: 'SHOPPING_BUSY' });
  leaving.abort();
  await assert.rejects(waiting);
  const next = queue.run(async () => 'next', live());
  finish();
  await running;
  assert.equal(await next, 'next');
  assert.equal(await queue.run(async () => 'idle', live()), 'idle');
});

test('the database cache expires, and database failures only cause a fresh search', async () => {
  const rows = new Map<string, Record<string, unknown>>();
  const db = {
    collection: () => ({
      createIndex: async () => 'index',
      findOne: async ({ _id }: { _id: string }) => rows.get(_id) || null,
      updateOne: async ({ _id }: { _id: string }, update: { $set: Record<string, unknown> }) =>
        rows.set(_id, { _id, ...update.$set }),
    }),
  } as unknown as Db;
  const cache = new MongoSearchCache(async () => db);
  const value = { results: [{ title: 'A' }], checkedAt: new Date().toISOString() };
  await cache.set('Sony XM5', value);
  assert.deepEqual(await cache.get('sony xm5'), value);
  assert.equal(JSON.stringify([...rows]).includes('Sony'), false);
  const checkedAt = new Date(Date.now() - SEARCH_CACHE_MS - 1000).toISOString();
  await cache.set('Sony XM5', { ...value, checkedAt });
  assert.equal(await cache.get('Sony XM5'), undefined);

  const down = new MongoSearchCache(async () => {
    throw new Error('Database unavailable');
  });
  const request = (async () => new Response(JSON.stringify(listings('WH-1000XM5')))) as typeof fetch;
  const result = await serpShopping('key', request, down)(product('WH-1000XM5'), live());
  assert.equal(result.offers.length, 1);
});
