import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecognitionApi } from './recognition-api';

describe('RecognitionApi', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('posts images to the backend without credentials or a browser API key', async () => {
    const result = {
      status: 'unidentified',
      name: '',
      brand: '',
      model: '',
      variant: '',
      category: 'Other',
      specs: [],
    };
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(result)));
    vi.stubGlobal('fetch', request);
    expect(
      await TestBed.inject(RecognitionApi).identify(
        'data:image/png;base64,aGVsbG8=',
        new AbortController().signal,
      ),
    ).toEqual(result);
    expect(request.mock.calls[0][0]).toBe('/api/products/recognize');
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
      mimeType: 'image/png',
      data: 'aGVsbG8=',
    });
    expect(request.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' });
  });
  it('reports server setup errors and rejects malformed success responses', async () => {
    const api = TestBed.inject(RecognitionApi);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: { message: 'Recognition is not configured.' } }), {
            status: 503,
          }),
        ),
    );
    await expect(
      api.identify('data:image/png;base64,aGVsbG8=', new AbortController().signal),
    ).rejects.toThrow('not configured');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')));
    await expect(
      api.identify('data:image/png;base64,aGVsbG8=', new AbortController().signal),
    ).rejects.toThrow('incomplete');
  });
});
