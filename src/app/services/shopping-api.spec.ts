import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShoppingApi } from './shopping-api';
import { SAMPLE_PRODUCTS } from '../data/sample-products';

describe('ShoppingApi', () => {
  it('accepts only an exact product destination from the link resolver',async()=>{
    const request=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({url:'https://www.myntra.com/tshirts/brand/red-shirt/123/buy'})))
      .mockResolvedValueOnce(new Response(JSON.stringify({url:'https://www.myntra.com/'})));
    vi.stubGlobal('fetch',request);const api=TestBed.inject(ShoppingApi);
    await expect(api.resolveProduct('signed-token',new AbortController().signal)).resolves.toContain('/123/buy');
    expect(request.mock.calls[0][0]).toBe('/api/products/retailer-link/signed-token');
    await expect(api.resolveProduct('signed-token',new AbortController().signal)).rejects.toThrow('exact product');
  });
  afterEach(() => vi.unstubAllGlobals());
  it('sends only product metadata to the local backend', async () => {
    const result = { offers: [], currency: 'INR', checkedAt: new Date().toISOString() };
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(result)));
    vi.stubGlobal('fetch', request);
    await expect(
      TestBed.inject(ShoppingApi).search(
        { ...SAMPLE_PRODUCTS[0], image: 'private-image' },
        new AbortController().signal,
      ),
    ).resolves.toEqual(result);
    expect(request.mock.calls[0][0]).toBe('/api/products/offers');
    const body = JSON.parse(request.mock.calls[0][1].body);
    expect(body).not.toHaveProperty('image');
    expect(body).not.toHaveProperty('offers');
    expect(body).not.toHaveProperty('history');
    expect(request.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' });
  });
  it('loads recorded observations without images, prices or similar-product mode', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ observations: [] })));
    vi.stubGlobal('fetch', request);
    await expect(TestBed.inject(ShoppingApi).history({ ...SAMPLE_PRODUCTS[0], image:'private-image' }, new AbortController().signal)).resolves.toEqual([]);
    expect(request.mock.calls[0][0]).toBe('/api/products/history');
    const body=JSON.parse(request.mock.calls[0][1].body);
    expect(body).not.toHaveProperty('similar');
    expect(body).not.toHaveProperty('image');
    expect(body).not.toHaveProperty('offers');
  });

  it('shows setup and quota errors instead of fake offers', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: { message: 'Price-search limit reached.' } }), {
            status: 503,
          }),
        ),
    );
    await expect(
      TestBed.inject(ShoppingApi).search(SAMPLE_PRODUCTS[0], new AbortController().signal),
    ).rejects.toThrow('limit reached');
  });
  it('includes selected title only for comparison, not for similar products', async () => {
    const request = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ offers: [], currency: 'INR', checkedAt: new Date().toISOString() }))));
    vi.stubGlobal('fetch', request);
    const product = { ...SAMPLE_PRODUCTS[0], selectedCandidate: { title: 'Chosen hoodie', retailer: 'Store', url: 'https://example.com/products/hoodie' } };
    const api = TestBed.inject(ShoppingApi);
    await api.search(product, new AbortController().signal);
    await api.similar(product, new AbortController().signal);
    expect(JSON.parse(request.mock.calls[0][1].body).selectedTitle).toBe('Chosen hoodie');
    expect(JSON.parse(request.mock.calls[1][1].body)).not.toHaveProperty('selectedTitle');
  });
  it('loads exact retailer history using the provider listing title and URL without a model', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify({ observations: [] })));
    vi.stubGlobal('fetch', request);
    const candidate = { title: 'OnePlus N6 4GB 128GB Midnight', retailer: 'Store', url: 'https://example.com/products/n6?variant=4-128' };
    await TestBed.inject(ShoppingApi).history({ ...SAMPLE_PRODUCTS[0], model: '', selectedCandidate: candidate }, new AbortController().signal);
    const body = JSON.parse(request.mock.calls[0][1].body);
    expect(body.listingUrl).toBe(candidate.url);
    expect(body.selectedTitle).toBe(candidate.title);
    expect(body.model).toBe('');
    expect(body).not.toHaveProperty('price');
  });
});
