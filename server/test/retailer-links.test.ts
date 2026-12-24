import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  RetailerLinks,
  directRetailerUrl,
  publicHttps,
  sameRetailerListing,
} from '../src/retailer-links.js';
import { createApp } from '../src/app.js';
import type { SavedProductsRepository } from '../src/saved-products.js';
import { productDestination } from '../../src/app/models/retailer-url.js';

const seller = {
  name: 'Myntra',
  title: 'Red V-neck Jersey T-shirt',
  price: '₹499',
  extracted_price: 499,
  link: 'http://www.myntra.com/tshirts/brand/red-jersey/123/buy',
};
test('retailer links reject Google pages, unsafe URLs and unwrap genuine outbound links', () => {
  assert.equal(productDestination('https://www.myntra.com/'), null);
  assert.equal(productDestination('https://www.myntra.com/red-tshirts'), null);
  assert.equal(productDestination('https://www.zara.com/in/'), null);
  assert.equal(productDestination('https://www.google.com/search?q=shirt'), null);
  assert.equal(
    productDestination('https://www.myntra.com/tshirts/brand/red-shirt/123/buy'),
    'https://www.myntra.com/tshirts/brand/red-shirt/123/buy',
  );
  assert.equal(directRetailerUrl('https://www.google.co.in/search?q=red-shirt'), undefined);
  assert.equal(
    directRetailerUrl('https://www.google.com/url?q=https%3A%2F%2Fwww.myntra.com%2Fproduct%2F123'),
    'https://www.myntra.com/product/123',
  );
  assert.equal(directRetailerUrl('javascript:alert(1)'), undefined);
  assert.equal(directRetailerUrl('https://127.0.0.1/private'), undefined);
  assert.equal(directRetailerUrl('https://172.16.1.2/private'), undefined);
  assert.equal(
    publicHttps('https://encrypted-tbn0.gstatic.com/shopping?q=image'),
    'https://encrypted-tbn0.gstatic.com/shopping?q=image',
  );
});
test('signed listing links survive process restarts and cache seller resolution', async () => {
  let calls = 0;
  const request: typeof fetch = async (url) => {
    calls++;
    assert.equal(new URL(String(url)).searchParams.get('engine'), 'google_immersive_product');
    return new Response(JSON.stringify({ product_results: { stores: [seller] } }));
  };
  const original = new RetailerLinks('private-test-key', request);
  const id = original.register('provider-page-token', 'Myntra', 'Red V-neck Jersey T-shirt', 499)!;
  assert.equal(id.includes('private-test-key'), false);
  const restarted = new RetailerLinks('private-test-key', request);
  const url = await restarted.resolve(id, new AbortController().signal);
  assert.equal(url, 'https://www.myntra.com/tshirts/brand/red-jersey/123/buy');
  assert.equal(await restarted.resolve(id, new AbortController().signal), url);
  assert.equal(calls, 1);
  await assert.rejects(restarted.resolve(id + 'tampered', new AbortController().signal), {
    code: 'RETAILER_LINK_EXPIRED',
  });
  await assert.rejects(
    new RetailerLinks('other-key', request).resolve(id, new AbortController().signal),
    { code: 'RETAILER_LINK_EXPIRED' },
  );
});
test('resolution does not substitute a different retailer, neckline or priced variant', async () => {
  assert.equal(
    sameRetailerListing('Red V-neck Jersey T-shirt', 'Red Round Neck Jersey T-shirt'),
    false,
  );
  for (const changed of [
    { ...seller, name: 'Different Store' },
    { ...seller, title: 'Red Round Neck Jersey T-shirt' },
    { ...seller, extracted_price: 999 },
  ]) {
    const service = new RetailerLinks(
      'key',
      async () => new Response(JSON.stringify({ product_results: { stores: [changed] } })),
    );
    const id = service.register('page-token', 'Myntra', 'Red V-neck Jersey T-shirt', 499)!;
    await assert.rejects(service.resolve(id, new AbortController().signal), {
      code: 'RETAILER_LINK_UNAVAILABLE',
    });
  }
});
test('expired links cannot trigger another provider lookup', async (t) => {
  const service = new RetailerLinks('key', async () => {
    throw new Error('No network expected');
  });
  const id = service.register('page-token', 'Myntra', 'Red V-neck Jersey T-shirt', 499)!;
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 16 * 60000);
  await assert.rejects(service.resolve(id, new AbortController().signal), {
    code: 'RETAILER_LINK_EXPIRED',
  });
  await assert.rejects(service.resolve('unknown', new AbortController().signal), {
    code: 'RETAILER_LINK_EXPIRED',
  });
});
test('visit route redirects to the retailer and never to Google', async (t) => {
  const repository = new Proxy(
    {},
    {
      get: () => () => {
        throw new Error('No database expected');
      },
    },
  ) as SavedProductsRepository;
  const app = createApp({
    repository,
    origins: ['http://localhost:4200'],
    verifyToken: async () => {
      throw new Error('Guest visit');
    },
    resolveRetailer: async (id) =>
      id === 'valid'
        ? 'https://www.myntra.com/tshirts/brand/red-shirt/123/buy'
        : 'https://www.google.com/search?q=shirt',
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await new Promise<void>((done) => server.once('listening', done));
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const good = await fetch(root + '/api/products/visit/valid', { redirect: 'manual' });
  assert.equal(good.status, 302);
  assert.equal(
    good.headers.get('location'),
    'https://www.myntra.com/tshirts/brand/red-shirt/123/buy',
  );
  const bad = await fetch(root + '/api/products/visit/wrong', { redirect: 'manual' });
  assert.equal(bad.status, 502);
  assert.equal(bad.headers.get('location'), null);
  assert.match(await bad.text(), /Retailer link unavailable/);
  const json = await fetch(root + '/api/products/retailer-link/valid');
  assert.equal(json.status, 200);
  assert.equal((await json.json()).url, 'https://www.myntra.com/tshirts/brand/red-shirt/123/buy');
  const rejected = await fetch(root + '/api/products/retailer-link/wrong');
  assert.equal(rejected.status, 404);
  assert.equal((await rejected.json()).error.code, 'RETAILER_LINK_UNAVAILABLE');
});
