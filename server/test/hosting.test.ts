import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { budgetedFetch, MemoryUsage } from '../src/daily-budget.js';
import { website } from '../src/website.js';

async function serve(t: TestContext, extra: Partial<Parameters<typeof createApp>[0]>) {
  const unused = async () => { throw new Error('unused'); };
  const app = createApp({
    repository: { list: unused, save: unused, remove: unused, import: unused, ready: unused, close: unused },
    verifyToken: unused, origins: ['https://snap.example'], ...extra,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test('website serves pages, deep links and assets without hiding API or missing-file errors', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'snapcompare-web-'));
  t.after(() => rmSync(directory, { recursive: true }));
  writeFileSync(join(directory, 'index.html'), '<script>let a = 1;</script><app-root></app-root>');
  writeFileSync(join(directory, 'main-ABCDEFGH.js'), 'export {};');
  const url = await serve(t, { website: website(directory, 'demo-project') });
  for (const path of ['/', '/saved', '/auth/action?mode=verifyEmail', '/index.html']) {
    const page = await fetch(url + path);
    assert.equal(page.status, 200, path);
    assert.match(await page.text(), /app-root/);
    assert.match(page.headers.get('content-security-policy')!, /script-src 'self' 'sha256-/);
    assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
  }
  assert.match((await fetch(url + '/main-ABCDEFGH.js')).headers.get('cache-control')!, /immutable/);
  assert.equal((await fetch(url + '/missing.js')).status, 404);
  assert.deepEqual(await (await fetch(url + '/api/health')).json(), { status: 'ok' });
  assert.equal((await fetch(url + '/api/saved-products')).status, 401);
});

test('rate limits are per visitor behind the proxy and ignore the header when not configured', async (t) => {
  const post = (url: string, ip: string) => fetch(url + '/api/products/visual-search', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: '{}',
  }).then((response) => response.status);
  const hosted = await serve(t, { clientIpHeader: 'cf-connecting-ip' });
  for (let i = 0; i < 3; i++) assert.equal(await post(hosted, '203.0.113.1'), 400);
  assert.equal(await post(hosted, '203.0.113.1'), 429);
  assert.equal(await post(hosted, '203.0.113.2'), 400);
  const local = await serve(t, {});
  for (let i = 0; i < 3; i++) assert.equal(await post(local, `203.0.113.${i}`), 400);
  assert.equal(await post(local, '203.0.113.9'), 429);
});

test('daily budget blocks provider calls at the limit without counting photo uploads', async () => {
  let calls = 0;
  const request = budgetedFetch('serpapi', 2, new MemoryUsage(), async () => { calls++; return new Response('{}'); });
  await request('https://serpapi.com/image');
  await request('https://serpapi.com/search.json');
  await request(new URL('https://serpapi.com/search.json'));
  await assert.rejects(request('https://serpapi.com/search.json'), { status: 503, code: 'DAILY_LIMIT' });
  assert.equal(calls, 3);
});

test('Render address is allowed automatically and production still rejects insecure origins', () => {
  assert.deepEqual(readConfig({ NODE_ENV: 'production', RENDER_EXTERNAL_URL: 'https://snap.onrender.com' }).origins, ['https://snap.onrender.com']);
  assert.deepEqual(readConfig({}).origins, ['http://localhost:4200', 'http://localhost:4201']);
  assert.throws(() => readConfig({ NODE_ENV: 'production' }), /HTTPS/);
});
