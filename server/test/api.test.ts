import type { HistoryEntry } from '../src/account-history.js';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { ApiError } from '../src/errors.js';
import { MongoSavedProducts } from '../src/mongo-repository.js';
import { readConfig } from '../src/config.js';
import type { SavedProductsRepository } from '../src/saved-products.js';
import { parseProduct, hydrateProduct } from '../src/saved-products.js';
import {
  savedProductInput,
  SavedProductInput,
  MAX_ACCOUNT_SAVES,
} from '../../src/app/models/saved-product.js';
import { SAMPLE_PRODUCTS } from '../../src/app/data/sample-products.js';

class MemoryRepository implements SavedProductsRepository {
  readonly users = new Map<string, SavedProductInput[]>();
  async list(uid: string) {
    return this.users.get(uid) || [];
  }
  async save(uid: string, product: SavedProductInput) {
    const existing = await this.list(uid);
    if (existing.length >= MAX_ACCOUNT_SAVES && !existing.some((item) => item.id === product.id))
      throw new ApiError(409, 'SAVE_LIMIT', 'Account is full.');
    this.users.set(uid, [product, ...existing.filter((item) => item.id !== product.id)]);
  }
  async remove(uid: string, id: string) {
    this.users.set(
      uid,
      (await this.list(uid)).filter((item) => item.id !== id),
    );
  }
  async import(uid: string, products: SavedProductInput[]) {
    const existing = await this.list(uid),
      ids = new Set(existing.map((item) => item.id));
    const added = products.filter((item) => !ids.has(item.id));
    if (existing.length + added.length > MAX_ACCOUNT_SAVES)
      throw new ApiError(409, 'SAVE_LIMIT', 'Account is full.');
    this.users.set(uid, [...existing, ...added]);
  }
  async ready() {}
  async close() {}
}

test('saved products retain an exact listing reference without accepting cached prices or images', () => {
  const listing = { title: 'OnePlus N6 4GB 128GB Midnight', retailer: 'Store', url: 'https://store.example/products/n6?variant=4-128' };
  const parsed = parseProduct({ ...input('listing-save'), selectedCandidate: listing });
  assert.deepEqual(parsed.selectedCandidate, listing);
  assert.equal(hydrateProduct(parsed).imageSearch, true);
  assert.deepEqual(hydrateProduct(parsed).selectedCandidate, listing);
  assert.throws(() => parseProduct({ ...input('listing-save'), selectedCandidate: { ...listing, price: 1 } }), { code: 'INVALID_PRODUCT' });
  assert.throws(() => parseProduct({ ...input('listing-save'), selectedCandidate: { ...listing, url: 'https://instagram.com/p/123' } }), { code: 'INVALID_PRODUCT' });
  assert.throws(() => parseProduct({ ...input('listing-save'), selectedCandidate: { ...listing, url: 'javascript:alert(1)' } }), { code: 'INVALID_PRODUCT' });
});
function input(id = 'product-1'): SavedProductInput {
  return {
    id,
    name: 'My laptop',
    brand: 'Example',
    model: 'ABC',
    variant: 'Silver',
    category: 'Laptops',
    specs: [{ label: 'RAM', value: '16GB' }],
    demo: false,
  };
}
async function harness(
  t: TestContext,
  repository: SavedProductsRepository = new MemoryRepository(),
) {
  const entries = new Map<string, HistoryEntry[]>();
  const accountHistory = {
    list: async (uid: string) => entries.get(uid) || [],
    save: async (uid: string, product: HistoryEntry) => { entries.set(uid, [product, ...(entries.get(uid) || []).filter(item => item.id !== product.id)]); },
    remove: async (uid: string, id: string) => { entries.set(uid, (entries.get(uid) || []).filter(item => item.id !== id)); },
    clear: async (uid: string) => { entries.delete(uid); },
  };
  const app = createApp({
    repository,
    accountHistory,
    origins: ['http://localhost:4200'],
    verifyToken: async (token) => {
      if (token === 'user-a-token') return { uid: 'user-a' };
      if (token === 'user-b-token') return { uid: 'user-b' };
      throw new Error('expired or forged token');
    },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  t.after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    await repository.close();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (path: string, options: RequestInit = {}) => fetch(base + path, options);
  const request = (uid = 'a', method = 'GET', path = '/api/saved-products', body?: unknown) =>
    call(path, {
      method,
      headers: {
        Authorization: `Bearer user-${uid}-token`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { repository, request, call };
}

test('liveness stays available, but readiness fails clearly without MongoDB configuration', async (t) => {
  const { call } = await harness(t, new MongoSavedProducts('', 'snapcompare'));
  assert.equal((await call('/api/health')).status, 200);
  const ready = await call('/api/ready');
  assert.equal(ready.status, 503);
  assert.equal((await ready.json()).error.code, 'DATABASE_NOT_CONFIGURED');
});
test('missing, malformed and rejected tokens cannot reach saved products', async (t) => {
  const { call } = await harness(t);
  for (const authorization of [
    '',
    'Basic user-a-token',
    'Bearer forged-token',
    'Bearer token extra',
  ]) {
    const response = await call('/api/saved-products', { headers: { authorization } });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'UNAUTHORIZED');
  }
});
test('ownership comes from verified tokens, and one user cannot read or delete another list', async (t) => {
  const { request } = await harness(t);
  assert.equal((await request('a', 'PUT', '/api/saved-products/product-1', input())).status, 200);
  assert.deepEqual((await (await request('b')).json()).products, []);
  assert.equal(
    (await request('a', 'PUT', '/api/saved-products/product-1', { ...input(), uid: 'user-b' }))
      .status,
    400,
  );
  assert.equal((await request('b', 'DELETE', '/api/saved-products/product-1')).status, 204);
  assert.equal((await (await request('a')).json()).products.length, 1);
  assert.equal((await request('a', 'DELETE', '/api/saved-products/product-1')).status, 204);
  assert.equal((await (await request('a')).json()).products.length, 0);
});
test('request validation rejects screenshots, forged price data, operators and mismatched identifiers', async (t) => {
  const { request } = await harness(t);
  for (const product of [
    { ...input(), image: 'data:image/png;base64,private' },
    { ...input(), offers: [{ price: 1 }] },
    { ...input(), history: [] },
    { ...input(), category: 'Wrong' },
    { ...input(), id: { $ne: null } },
    { ...input(), name: '' },
    {
      ...input(),
      specs: [
        { label: 'RAM', value: '16GB' },
        { label: 'RAM', value: '8GB' },
      ],
    },
  ])
    assert.equal((await request('a', 'PUT', '/api/saved-products/product-1', product)).status, 400);
  assert.equal((await request('a', 'PUT', '/api/saved-products/other-id', input())).status, 400);
});
test('saved custom products contain no invented prices, while examples use canonical demo data', async (t) => {
  const { request } = await harness(t);
  const response = await request('a', 'PUT', '/api/saved-products/product-1', input());
  const product = (await response.json()).product;
  assert.deepEqual(product.offers, []);
  assert.deepEqual(product.history, []);
  assert.equal(product.image, undefined);
  const example = savedProductInput(SAMPLE_PRODUCTS[0]);
  const sample = await request('a', 'PUT', `/api/saved-products/${example.id}`, {
    ...example,
    name: 'Forged title',
  });
  assert.equal((await sample.json()).product.name, SAMPLE_PRODUCTS[0].name);
  const list = await request('a');
  assert.equal(list.headers.get('cache-control'), 'no-store');
});
test('guest imports are idempotent, user-scoped and reject duplicate or oversized batches', async (t) => {
  const { request } = await harness(t);
  const body = { products: [input(), input('product-2')] };
  for (let i = 0; i < 2; i++)
    assert.equal((await request('a', 'POST', '/api/saved-products/import', body)).status, 200);
  assert.equal((await (await request('a')).json()).products.length, 2);
  assert.equal((await (await request('b')).json()).products.length, 0);
  for (const body of [
    { products: [] },
    { products: [input(), input()] },
    { products: Array.from({ length: 31 }, (_, i) => input(`id-${i}`)) },
    { products: [input()], uid: 'user-b' },
  ])
    assert.equal((await request('a', 'POST', '/api/saved-products/import', body)).status, 400);
});
test('quota errors propagate without overwriting the existing list', async (t) => {
  const repository = new MemoryRepository();
  repository.users.set(
    'user-a',
    Array.from({ length: 100 }, (_, i) => input(`id-${i}`)),
  );
  const { request } = await harness(t, repository);
  assert.equal(
    (await request('a', 'PUT', '/api/saved-products/new-product', input('new-product'))).status,
    409,
  );
  assert.equal(
    (await request('a', 'POST', '/api/saved-products/import', { products: [input('new-product')] }))
      .status,
    409,
  );
  assert.equal((await (await request('a')).json()).products.length, 100);
});
test('CORS preflight permits only explicit origins and request bodies require bounded JSON', async (t) => {
  const { call } = await harness(t);
  const preflight = await call('/api/saved-products', {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:4200',
      'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:4200');
  assert.equal(
    (await call('/api/saved-products', { headers: { Origin: 'https://untrusted.example' } }))
      .status,
    403,
  );
  const headers = { Authorization: 'Bearer user-a-token', 'Content-Type': 'application/json' };
  assert.equal(
    (await call('/api/saved-products/product-1', { method: 'PUT', headers, body: '{invalid' }))
      .status,
    400,
  );
  assert.equal(
    (
      await call('/api/saved-products/product-1', {
        method: 'PUT',
        headers: { Authorization: 'Bearer user-a-token', 'Content-Type': 'text/plain' },
        body: 'test',
      })
    ).status,
    415,
  );
  assert.equal(
    (
      await call('/api/saved-products/product-1', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ name: 'x'.repeat(140000) }),
      })
    ).status,
    413,
  );
});
test('unexpected backend errors return a request ID without leaking database secrets', async (t) => {
  const repository = new MemoryRepository();
  repository.list = async () => {
    throw new Error('mongodb+srv://private-user:secret@private-host/');
  };
  t.mock.method(console, 'error', () => {});
  const { request } = await harness(t, repository);
  const response = await request('a');
  assert.equal(response.status, 500);
  const text = await response.text();
  assert.ok(!text.includes('secret'));
  assert.ok(!text.includes('private-host'));
  assert.ok(JSON.parse(text).requestId);
});
test('rate limits protect the authenticated API', async (t) => {
  const { request } = await harness(t);
  let response: Response | undefined;
  for (let i = 0; i < 121; i++) response = await request('a');
  assert.equal(response!.status, 429);
  assert.equal((await response!.json()).error.code, 'RATE_LIMIT');
});
test('configuration validates origins and rejects verification bypasses without exposing secret values', () => {
  assert.equal(readConfig({}).projectId, 'snapcompare-anusha-261112');
  assert.throws(
    () => readConfig({ MONGODB_URI: 'private-invalid-secret' }),
    (error) => error instanceof Error && !error.message.includes('private-invalid-secret'),
  );
  assert.throws(() => readConfig({ CORS_ORIGINS: '*' }));
  assert.throws(() =>
    readConfig({ NODE_ENV: 'production', CORS_ORIGINS: 'http://localhost:4200' }),
  );
  assert.throws(() => readConfig({ FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099' }));
});


test('account history and previews require authentication and remain isolated by verified UID', async t => {
  const { call, request } = await harness(t);
  assert.equal((await call('/api/history')).status, 401);
  const image = 'data:image/jpeg;base64,/9j/';
  assert.equal((await request('a', 'PUT', '/api/history/my-photo', { ...input('my-photo'), image })).status, 200);
  const a = await (await request('a', 'GET', '/api/history')).json();
  assert.equal(a.products[0].image, image);
  assert.deepEqual((await (await request('b', 'GET', '/api/history')).json()).products, []);
  await request('b', 'DELETE', '/api/history/my-photo');
  await request('b', 'DELETE', '/api/history');
  assert.equal((await (await request('a', 'GET', '/api/history')).json()).products.length, 1);
  assert.equal((await request('a', 'PUT', '/api/history/my-photo', { ...input('my-photo'), uid: 'user-b', image })).status, 400);
  assert.equal((await request('a', 'PUT', '/api/history/my-photo', { ...input('my-photo'), image: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 400);
  assert.equal((await request('a', 'PUT', '/api/history/my-photo', { ...input('my-photo'), image: 'data:image/png;base64,/9j/' })).status, 400);
  assert.equal((await request('a', 'PUT', '/api/history/my-photo', { ...input('my-photo'), image: 'x'.repeat(280001) })).status, 400);
  await request('a', 'DELETE', '/api/history/my-photo');
  assert.deepEqual((await (await request('a', 'GET', '/api/history')).json()).products, []);
});
