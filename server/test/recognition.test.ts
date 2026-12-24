import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { geminiRecognizer, parseImage } from '../src/recognition.js';
import { createApp } from '../src/app.js';
import { ApiError } from '../src/errors.js';
import type { SavedProductsRepository } from '../src/saved-products.js';

const image = {
  mimeType: 'image/png' as const,
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
};
const suggestion = {
  status: 'identified',
  name: 'Sony WH-1000XM5',
  brand: 'Sony',
  model: 'WH-1000XM5',
  variant: '',
  category: 'Headphones',
  specs: [{ label: 'Color', value: 'Black' }],
};
const completed = (value: unknown) => ({
  candidates: [
    {
      finishReason: 'STOP',
      content: { parts: [{ text: typeof value === 'string' ? value : JSON.stringify(value) }] },
    },
  ],
});
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('image validation rejects URLs, noncanonical base64, mismatched formats and oversized input', () => {
  assert.deepEqual(parseImage(image), image);
  for (const input of [
    { url: 'https://example.com/image.png' },
    { ...image, data: 'invalid!' },
    { ...image, mimeType: 'image/jpeg' },
    { ...image, data: 'A'.repeat(14_000_000) },
  ])
    assert.throws(
      () => parseImage(input),
      (error) => error instanceof ApiError && error.code === 'INVALID_IMAGE',
    );
});
test('Gemini call keeps key in server header, uses stateless generation and requests only structured product details', async () => {
  const recognize = geminiRecognizer('test-secret', 'gemini-3.8-flash', async (url, init) => {
    assert.equal(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
    );
    assert.equal((init?.headers as Record<string, string>)['x-goog-api-key'], 'test-secret');
    const body = JSON.parse(init?.body as string);
    assert.equal(body.store, undefined);
    assert.equal(body.contents[0].parts[1].inlineData.data, image.data);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.equal(JSON.stringify(body).includes('test-secret'), false);
    return response(completed(suggestion));
  });
  assert.deepEqual(await recognize(image, new AbortController().signal), suggestion);
});
test('unidentified responses discard guessed metadata and exact matches require a model', async () => {
  const unidentified = geminiRecognizer('key', 'gemini-3.8-flash', async () =>
    response(completed({ ...suggestion, status: 'unidentified' })),
  );
  const result = await unidentified(image, new AbortController().signal);
  assert.equal(result.name, '');
  assert.deepEqual(result.specs, []);
  const partial = geminiRecognizer('key', 'gemini-3.8-flash', async () =>
    response(completed({ ...suggestion, model: '' })),
  );
  assert.equal((await partial(image, new AbortController().signal)).status, 'partial');
});
test('provider errors and malformed or incomplete responses return safe errors', async () => {
  for (const upstream of [
    response({ private: 'provider secret' }, 403),
    response({ status: 'incomplete', output_text: '{}' }),
    response(completed('not json')),
    response(completed({ ...suggestion, offers: [] })),
  ]) {
    const recognize = geminiRecognizer('key', 'gemini-3.8-flash', async () => upstream);
    await assert.rejects(
      recognize(image, new AbortController().signal),
      (error) =>
        error instanceof ApiError && error.status === 502 && !error.message.includes('secret'),
    );
  }
});
test('missing key, quota and timeout give distinct recoverable failures', async () => {
  await assert.rejects(
    geminiRecognizer('', 'gemini-3.8-flash')(image, new AbortController().signal),
    { code: 'RECOGNITION_NOT_CONFIGURED' },
  );
  await assert.rejects(
    geminiRecognizer('key', 'gemini-3.8-flash', async () => response({}, 429))(
      image,
      new AbortController().signal,
    ),
    { code: 'RECOGNITION_BUSY' },
  );
  await assert.rejects(
    geminiRecognizer('key', 'gemini-3.8-flash', async () => response({}, 503))(
      image,
      new AbortController().signal,
    ),
    { code: 'RECOGNITION_BUSY' },
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    geminiRecognizer('key', 'gemini-3.8-flash', async () => {
      throw new Error('aborted');
    })(image, controller.signal),
    { code: 'RECOGNITION_TIMEOUT' },
  );
});
test('recognition endpoint works for guests without database access and applies validation and rate limits', async (t) => {
  let calls = 0;
  const repository = new Proxy(
    {},
    {
      get: () => () => {
        throw new Error('Database must not be accessed');
      },
    },
  ) as SavedProductsRepository;
  const app = createApp({
    repository,
    origins: ['http://localhost:4200'],
    verifyToken: async () => {
      throw new Error('No login needed');
    },
    recognize: async () => {
      calls++;
      return suggestion as Awaited<ReturnType<ReturnType<typeof geminiRecognizer>>>;
    },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/products/recognize`;
  const send = (body: unknown) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const good = await send(image);
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), suggestion);
  assert.equal((await send({ ...image, data: 'bad' })).status, 400);
  for (let i = 0; i < 3; i++) await send(image);
  const limited = await send(image);
  assert.equal(limited.status, 429);
  assert.equal(calls, 4);
});
