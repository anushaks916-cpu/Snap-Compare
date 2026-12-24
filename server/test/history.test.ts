import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { historyKey, observationsFor } from '../src/price-history.js';
import { parseGoogleHistory, serpImportedHistory } from '../src/imported-history.js';
import { createApp } from '../src/app.js';
import type {
  ShoppingQuery,
  ShoppingResult,
  PriceObservation,
} from '../../src/app/models/shopping.js';
import type { SavedProductsRepository } from '../src/saved-products.js';

const query: ShoppingQuery = {
  name: 'Sony WH-1000XM5',
  brand: 'Sony',
  model: 'WH-1000XM5',
  variant: 'Black',
  category: 'Headphones',
  specs: [],
};
const result: ShoppingResult = {
  currency: 'INR',
  checkedAt: '2026-11-13T00:00:00.000Z',
  offers: [
    {
      retailer: 'Store',
      title: 'Sony WH1000XM5 Black',
      price: 24999,
      delivery: 'Check listing',
      url: 'https://example.com/headphones',
      match: 'model',
      comparable: true,
    },
  ],
};

test('Google history requires matching product details and INR, and filters invalid historical prices', () => {
  const product = { title: 'Sony WH-1000XM5 Black', price_insights: { currency: 'INR', stores: [{ name: 'Store', prices: [
    { date: 'Nov 10, 2026', price: 24999 }, { date: '2026-11-11', price: 23999 },
    { date: 'tomorrow', price: 1 }, { date: 'Nov 12, 2099', price: 1 }, { date: 'Nov 12, 2026', price: -1 },
  ] }] } };
  assert.equal(parseGoogleHistory(query, product).observations.length, 2);
  assert.equal(parseGoogleHistory(query, { ...product, title: 'Sony WH-1000XM4 Black' }).observations.length, 0);
  assert.equal(parseGoogleHistory(query, { ...product, title: 'Sony WH-1000XM5 Silver' }).observations.length, 0);
  assert.equal(parseGoogleHistory(query, { ...product, price_insights: { ...product.price_insights, currency: 'USD' } }).observations.length, 0);
  assert.equal(parseGoogleHistory({ ...query, model: '' }, product).observations.length, 0);
});

test('Google history uses fixed provider endpoints, matches the model and caches results', async () => {
  const requests: URL[] = [];
  const lookup = serpImportedHistory('private-key', async (input) => {
    const url = new URL(String(input)); requests.push(url);
    assert.equal(url.origin, 'https://serpapi.com');
    assert.equal(url.searchParams.get('gl'), 'in');
    return new Response(JSON.stringify(url.searchParams.get('engine') === 'google_shopping'
      ? { shopping_results: [{ title: 'Sony WH-1000XM4 Black', product_id: '999999' }, { title: 'Sony WH-1000XM5 Black', product_id: '123456' }] }
      : { product_results: { title: 'Sony WH-1000XM5 Black', price_insights: { currency: 'INR', stores: [{ name: 'Store', prices: [{ date: 'Nov 10, 2026', price: 24999 }] }] } } }));
  });
  const history = await lookup(query, new AbortController().signal);
  assert.equal(history.observations.length, 1);
  assert.equal(requests[1].searchParams.get('engine'), 'google_product');
  assert.equal(requests[1].searchParams.get('product_id'), '123456');
  await lookup(query, new AbortController().signal);
  assert.equal(requests.length, 2);
});
test('history identities separate configurations but ignore name formatting and spec ordering', () => {
  assert.equal(historyKey(query), historyKey({ ...query, name: 'A longer marketing name' }));
  assert.notEqual(historyKey(query), historyKey({ ...query, variant: 'Silver' }));
  assert.notEqual(historyKey(query), historyKey({ ...query, name: 'Sony WH-1000XM5 Refurbished' }));
  assert.equal(
    historyKey({
      ...query,
      specs: [
        { label: 'Color', value: 'Black' },
        { label: 'Size', value: 'One size' },
      ],
    }),
    historyKey({
      ...query,
      specs: [
        { label: 'Size', value: 'One size' },
        { label: 'Color', value: 'Black' },
      ],
    }),
  );
});
test('observations use the provider-check timestamp and deduplicate cached searches', () => {
  assert.deepEqual(
    observationsFor(query, {
      ...result,
      offers: result.offers.map((offer) => ({ ...offer, comparable: false })),
    }),
    [],
  );
  assert.equal(observationsFor(query, result)[0]._id, observationsFor(query, result)[0]._id);
  assert.equal(observationsFor(query, result)[0].observedAt.toISOString(), result.checkedAt);
  assert.notEqual(
    observationsFor(query, result)[0]._id,
    observationsFor(query, { ...result, checkedAt: '2026-11-14T00:00:00.000Z' })[0]._id,
  );
  assert.deepEqual(observationsFor({ ...query, similar: true }, result), []);
  assert.deepEqual(observationsFor({ ...query, model: '' }, result), []);
  assert.deepEqual(
    observationsFor(query, {
      ...result,
      offers: result.offers.map((offer) => ({ ...offer, match: 'possible' })),
    }),
    [],
  );
});

test('exact retailer listing history works without a model and keeps variants and retailers separate', () => {
  const listing = { ...query, model: '', name: 'OnePlus N6', selectedTitle: 'OnePlus N6 4GB 128GB Midnight', listingUrl: 'https://store.example/products/n6?variant=4-128' };
  const price: ShoppingResult = { ...result, offers: [{ ...result.offers[0], title: listing.selectedTitle, url: listing.listingUrl, match: 'possible', comparable: false, origin: 'image' }] };
  const rows = observationsFor(listing, price);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].price, 24999);
  assert.equal(rows[0]._id, observationsFor(listing, price)[0]._id);
  assert.deepEqual(observationsFor(listing, { ...price, offers: [{ ...price.offers[0], url: 'https://other.example/products/n6' }] }), []);
  assert.deepEqual(observationsFor(listing, { ...price, offers: [{ ...price.offers[0], title: 'OnePlus N6 8GB 256GB' }] }), []);
  assert.notEqual(historyKey(listing), historyKey({ ...listing, listingUrl: 'https://store.example/products/n6?variant=8-256' }));
  assert.notEqual(historyKey(listing), historyKey({ ...listing, selectedTitle: 'OnePlus N6 8GB 256GB Midnight' }));
  assert.notEqual(historyKey(listing), historyKey({ ...listing, listingUrl: 'https://other.example/products/n6?variant=4-128' }));
});

test('visual search records provider prices and never accepts a price from the browser', async (t) => {
  const records: Array<{ query: ShoppingQuery; result: ShoppingResult }> = [];
  const app = createApp({
    repository: {} as SavedProductsRepository, verifyToken: async () => { throw new Error('No authentication expected'); }, origins: [],
    visualSearch: async () => [{ title: 'OnePlus N6 4GB 128GB', retailer: 'Store', url: 'https://store.example/products/n6', price: { amount: 13999, currency: 'INR', checkedAt: result.checkedAt } }],
    priceHistory: { record: async (query, result) => { records.push({ query, result }); }, list: async () => [], close: async () => {} },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/products/visual-search`;
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: { mimeType: 'image/jpeg', data: '/9j/' }, price: 1 }) });
  assert.equal(response.status, 200);
  assert.equal(records.length, 1);
  assert.equal(records[0].result.offers[0].price, 13999);
  assert.equal(records[0].query.model, '');
  assert.equal(observationsFor(records[0].query, records[0].result).length, 1);
});
test('offers record history and history remains readable independently of search availability', async (t) => {
  const rows = new Map<string, PriceObservation>();
  let failing = false;
  const history = {
    async record(q: ShoppingQuery, r: ShoppingResult) {
      if (failing) throw new Error('private database details');
      for (const row of observationsFor(q, r))
        rows.set(row._id, { ...row, observedAt: row.observedAt.toISOString() });
    },
    async list() {
      if (failing) throw new Error('private database details');
      return [...rows.values()];
    },
    async close() {},
  };
  const repository = new Proxy(
    {},
    {
      get: () => () => {
        throw new Error('No account data access');
      },
    },
  ) as SavedProductsRepository;
  const app = createApp({
    repository,
    origins: ['http://localhost:4200'],
    verifyToken: async () => {
      throw new Error('Guest access');
    },
    searchOffers: async () => result,
    priceHistory: history,
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await new Promise<void>((done) => server.once('listening', done));
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (path: string, body: unknown = query) =>
    fetch(root + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const first = await send('/api/products/offers');
  assert.equal(first.status, 200);
  assert.equal((await first.json()).observations.length, 1);
  await send('/api/products/offers');
  assert.equal(rows.size, 1);
  const stored = await send('/api/products/history');
  assert.equal((await stored.json()).observations[0].price, 24999);
  assert.equal((await send('/api/products/history', { ...query, similar: true })).status, 400);
  failing = true;
  const partial = await send('/api/products/offers');
  assert.equal(partial.status, 200);
  const body = await partial.json();
  assert.equal(body.offers.length, 1);
  assert.ok(body.historyError);
  assert.equal(JSON.stringify(body).includes('private'), false);
});
