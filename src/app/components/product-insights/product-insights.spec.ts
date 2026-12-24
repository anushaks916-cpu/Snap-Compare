import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { ProductInsights } from './product-insights';
import { ProductStore } from '../../services/product-store';
import { ShoppingApi } from '../../services/shopping-api';
import { SAMPLE_PRODUCTS } from '../../data/sample-products';
import { Product } from '../../models/product';
import { ShoppingResult } from '../../models/shopping';

const result: ShoppingResult = {
  offers: [
    {
      retailer: 'Store A',
      title: 'My headphones',
      price: 12345,
      delivery: 'Check listing',
      url: 'https://example.com/product',
      linkType: 'retailer',
      match: 'model',
      comparable: true,
    },
  ],
  checkedAt: new Date().toISOString(),
  currency: 'INR',
};
function setup() {
  const selected = signal<Product | null>(null);
  const search =
    vi.fn<(product: Product, signal: AbortSignal, similar?: boolean) => Promise<ShoppingResult>>();
  const similar = vi
    .fn<(product: Product, signal: AbortSignal) => Promise<ShoppingResult>>()
    .mockResolvedValue({ ...result, offers: [] });
  const resolveProduct = vi.fn<(token: string, signal: AbortSignal) => Promise<string>>();
  TestBed.configureTestingModule({
    providers: [
      { provide: ProductStore, useValue: { selected } },
      { provide: ShoppingApi, useValue: { search, similar, resolveProduct } },
    ],
  });
  const view = TestBed.runInInjectionContext(() => new ProductInsights());
  return { selected, search, similar, resolveProduct, view };
}
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};
describe('Product price loading', () => {
  it('loads another matching retailer history even when the selected retailer has none and current prices are missing', async () => {
    const { selected, view } = setup();
    const own = { title: 'OnePlus N6 | 4GB+128GB | Midnight Green', retailer: 'OnePlus', url: 'https://oneplus.example/products/n6' };
    const croma = { title: 'Buy OnePlus N6 5G (4GB RAM, 128GB, Midnight Green)', retailer: 'Croma', url: 'https://croma.example/products/n6' };
    const wrongVariant = { ...croma, title: 'OnePlus N6 6GB+128GB Midnight Green', url: 'https://croma.example/products/n6-6gb' };
    const rows = [{ retailer: 'Croma', title: croma.title, price: 23999, observedAt: new Date().toISOString(), listingId: 'croma-n6-4gb' }];
    const history = vi.fn().mockImplementation(async (product: Product) => product.selectedCandidate?.url === croma.url ? rows : []);
    Object.assign(TestBed.inject(ShoppingApi), { history });
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false, model: 'N6', specs: [], variant: '', imageSearch: true, photoDetailsPending: true, selectedCandidate: own });
    view.photoCandidates.set([own, croma, wrongVariant]);
    TestBed.tick(); await settle();
    expect(history).toHaveBeenCalledTimes(2);
    expect(view.observations()).toEqual(rows);
  });
  it('ignores late history responses after switching image selections', async () => {
    const { selected, search, view } = setup();
    search.mockResolvedValue({ ...result, offers: [] });
    let finishOld!: (rows: any[]) => void;
    const old = { title: 'Old hoodie', retailer: 'Old store', url: 'https://old.example/products/hoodie' };
    const next = { title: 'New hoodie', retailer: 'New store', url: 'https://new.example/products/hoodie' };
    const rows = [{ retailer: 'New store', title: next.title, price: 999, observedAt: new Date().toISOString(), listingId: 'new' }];
    const history = vi.fn().mockReturnValueOnce(new Promise((resolve) => { finishOld = resolve; })).mockResolvedValueOnce(rows);
    Object.assign(TestBed.inject(ShoppingApi), { history });
    selected.set({ ...SAMPLE_PRODUCTS[0], id: 'old', model: '', imageSearch: true, selectedCandidate: old });
    TestBed.tick(); await settle();
    selected.set({ ...SAMPLE_PRODUCTS[0], id: 'next', model: '', imageSearch: true, selectedCandidate: next });
    TestBed.tick(); await settle();
    finishOld([{ ...rows[0], price: 1, listingId: 'old' }]);
    await settle();
    expect(history.mock.calls[0][1].aborted).toBe(true);
    expect(view.observations()).toEqual(rows);
    expect(view.historyLoading()).toBe(false);
  });
  it('retains the chosen listing price when refreshed image results omit that listing', () => {
    const { selected, view } = setup();
    const candidate = { title: 'Chosen hoodie', retailer: 'Store', url: 'https://example.com/products/hoodie', price: { amount: 999, currency: 'INR' as const, checkedAt: new Date().toISOString() } };
    selected.set({ ...SAMPLE_PRODUCTS[0], model: '', specs: [], variant: '', demo: false, imageSearch: true, photoDetailsPending: true, selectedCandidate: candidate });
    view.photoCandidates.set([]);
    expect(view.offers()[0].price).toBe(999);
  });
  it('keeps Google history separate from recorded observations and preserves recorded history on lookup failure', async () => {
    const { selected, search, view } = setup();
    search.mockResolvedValue(result);
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false });
    TestBed.tick(); await settle();
    const rows = [{ retailer: 'Store', title: 'History product', price: 1000, observedAt: new Date().toISOString(), listingId: 'recorded' }];
    view.observations.set(rows);
    const googleHistory = vi.fn().mockResolvedValue({ observations: [{ ...rows[0], listingId: 'google:product' }], message: 'Google history' });
    Object.assign(TestBed.inject(ShoppingApi), { googleHistory });
    await view.loadGoogleHistory();
    expect(view.googleObservations()[0].listingId).toBe('google:product');
    expect(view.observations()).toEqual(rows);
    googleHistory.mockRejectedValue(new Error('Google unavailable'));
    await view.loadGoogleHistory();
    expect(view.observations()).toEqual(rows);
    expect(view.googleHistoryMessage()).toBe('Google unavailable');
  });
  it('loads listing history for an image selection before model verification', async () => {
    const { selected, search, view } = setup();
    const candidate = { title: 'OnePlus N6 4GB 128GB Midnight', retailer: 'Store', url: 'https://example.com/products/n6?variant=4-128' };
    const rows = [{ retailer: 'Store', title: candidate.title, price: 13999, observedAt: new Date().toISOString(), listingId: 'n6-4-128' }];
    const history = vi.fn().mockResolvedValue(rows);
    Object.assign(TestBed.inject(ShoppingApi), { history });
    selected.set({ ...SAMPLE_PRODUCTS[0], model: '', imageSearch: true, photoDetailsPending: true, selectedCandidate: candidate });
    TestBed.tick();
    await settle();
    expect(history).toHaveBeenCalledWith(expect.objectContaining({ selectedCandidate: candidate, model: '' }), expect.any(AbortSignal));
    expect(view.observations()).toEqual(rows);
    expect(view.historyLoading()).toBe(false);
    expect(search).not.toHaveBeenCalled();
  });
  it('shows the named playR hoodie across retailers immediately after selection, before size verification', () => {
    const { selected, search, view } = setup();
    const checkedAt = new Date().toISOString();
    const own = { title: 'playR x UP Yoddha Hoodie for Men – Breathable, Lightweight', retailer: 'playR', url: 'https://playr.in/products/up-yoddha', price: { amount: 1499, currency: 'INR' as const, checkedAt } };
    const amazon = { ...own, title: 'Buy playR x UP Yoddha Hoodie for Men – Breathable', retailer: 'Amazon.in', url: 'https://www.amazon.in/dp/B012345678', price: { ...own.price, amount: 1399 } };
    const other = { ...own, title: 'Vastra Savvy Graphic Print Hoodie', retailer: 'Flipkart', url: 'https://flipkart.com/hoodie/p/itm123' };
    const unpriced = { ...own, retailer: 'Another retailer', url: 'https://another.example/products/yoddha', price: undefined };
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false, model: '', brand: '', variant: '', specs: [], imageSearch: true, photoDetailsPending: true, selectedCandidate: own });
    view.photoCandidates.set([own, amazon, other, unpriced]);
    TestBed.tick();
    expect(view.offers().map((row) => [row.retailer, row.price])).toEqual([['Amazon.in', 1399], ['playR', 1499]]);
    expect(view.best()).toBe(1399);
    expect(view.bestPrice().level).toBe('listed');
    expect(view.unpricedListings()).toEqual([unpriced]);
    expect(view.retailerSites()).toBe(3);
    expect(view.isBest(view.offers()[0])).toBe(true);
    expect(search).not.toHaveBeenCalled();
    expect(view.comparableOffers()).toEqual([]);
    expect(view.savings()).toBeNull();
  });
  it('retains image listing prices when text search fails, without counting them as verified savings', async () => {
    const { selected, search, view } = setup();
    search.mockRejectedValue(new Error('Text search unavailable'));
    const candidate = { title: 'Navy hoodie', retailer: 'Store', url: 'https://example.com/products/hoodie', price: { amount: 1299, currency: 'INR' as const, checkedAt: new Date().toISOString() } };
    selected.set({ ...SAMPLE_PRODUCTS[0], category: 'Fashion & Accessories', model: '', variant: '', specs: [], demo: false, imageSearch: true, photoDetailsPending: false, selectedCandidate: candidate });
    view.photoCandidates.set([candidate, { ...candidate, url: 'https://example.com/products/different-hoodie', price: { ...candidate.price, amount: 99 } }]);
    TestBed.tick();
    await settle();
    expect(view.offers()[0].price).toBe(1299);
    expect(view.offers()).toHaveLength(1);
    expect(view.offers()[0].origin).toBe('image');
    expect(view.pricesError()).toBe('Text search unavailable');
    expect(view.best()).toBe(1299);
    expect(view.bestPrice().level).toBe('listed');
    expect(view.savings()).toBeNull();
    expect(view.offerGroups()[0].label).toContain('retailer price candidates');
  });
  it('waits for an image candidate or confirmed details before making price requests', async () => {
    const { selected, search, view } = setup();
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false, imageSearch: true, photoDetailsPending: true });
    TestBed.tick();
    await settle();
    expect(search).not.toHaveBeenCalled();
    expect(view.pricesLoading()).toBe(false);
  });
  it('uses only product URLs or exact-link resolution, never a retailer homepage', () => {
    const { view } = setup();
    const item = {
      ...result.offers[0],
      retailer: 'Myntra',
      url: 'https://www.google.com/search?q=shirt',
      linkType: 'shopping' as const,
      retailerToken: 'signed-token',
      storeUrl: 'https://www.myntra.com/',
    };
    expect(view.retailerHref(item)).toBe('/api/products/visit/signed-token');
    expect(view.retailerHref({ ...item, retailerToken: undefined })).toBeNull();
    expect(
      view.retailerHref({
        ...item,
        url: 'https://www.myntra.com/',
        linkType: 'retailer',
        retailerToken: undefined,
      }),
    ).toBeNull();
    expect(view.retailerHref(result.offers[0])).toBe('https://example.com/product');
  });
  it('keeps examples local and loads live listings only for custom products', async () => {
    const { selected, search, view } = setup();
    selected.set(SAMPLE_PRODUCTS[0]);
    TestBed.tick();
    expect(search).not.toHaveBeenCalled();
    expect(view.offers()).toEqual(SAMPLE_PRODUCTS[0].offers);
    search.mockResolvedValue(result);
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false, offers: [] });
    TestBed.tick();
    await settle();
    expect(search).toHaveBeenCalledTimes(1);
    expect(view.best()).toBe(12345);
    expect(view.pricesLoading()).toBe(false);
  });
  it('opens the resolved product page instead of the retailer homepage', async () => {
    const { resolveProduct, view } = setup();
    const tab = {
      opener: {},
      closed: false,
      document: { title: '', body: { textContent: '' } },
      location: { replace: vi.fn() },
      close: vi.fn(),
    };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    try {
      resolveProduct.mockResolvedValue('https://www.myntra.com/tshirts/brand/red-shirt/123/buy');
      const offer = {
        ...result.offers[0],
        linkType: 'shopping' as const,
        retailerToken: 'signed',
        url: undefined,
        storeUrl: 'https://www.myntra.com/',
      };
      const event = new Event('click', { cancelable: true });
      await view.visitProduct(offer, event);
      expect(event.defaultPrevented).toBe(true);
      expect(tab.location.replace).toHaveBeenCalledWith(
        'https://www.myntra.com/tshirts/brand/red-shirt/123/buy',
      );
      expect(tab.opener).toBeNull();
      expect(view.linkPending().size).toBe(0);
    } finally {
      open.mockRestore();
    }
  });
  it('shows an inline failure and closes the pending tab without opening a homepage', async () => {
    const { resolveProduct, view } = setup();
    const tab = {
      opener: {},
      closed: false,
      document: { title: '', body: { textContent: '' } },
      location: { replace: vi.fn() },
      close: vi.fn(),
    };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    try {
      resolveProduct.mockRejectedValue(new Error('Exact product link unavailable'));
      const offer = {
        ...result.offers[0],
        linkType: 'shopping' as const,
        retailerToken: 'signed',
        url: undefined,
        storeUrl: 'https://www.myntra.com/',
      };
      await view.visitProduct(offer, new Event('click', { cancelable: true }));
      expect(tab.close).toHaveBeenCalled();
      expect(tab.location.replace).not.toHaveBeenCalled();
      expect(view.linkErrors()[view.linkId(offer)]).toBe('Exact product link unavailable');
    } finally {
      open.mockRestore();
    }
  });
  it('highlights a possible match only as the lowest listed price', async () => {
    const { selected, search, view } = setup();
    search.mockResolvedValue({
      ...result,
      offers: result.offers.map((offer) => ({ ...offer, match: 'possible' })),
    });
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false, offers: [] });
    TestBed.tick();
    await settle();
    expect(view.offers()).toHaveLength(1);
    expect(view.best()).toBe(12345);
    expect(view.bestPrice().level).toBe('listed');
    expect(view.isBest(view.offers()[0])).toBe(true);
    expect(view.comparableOffers()).toEqual([]);
    expect(view.savings()).toBeNull();
  });

  it('loads alternatives only once the shopper reaches them, and cancels them on product changes', async () => {
    const { selected, search, similar, view } = setup();
    search.mockResolvedValue(result);
    similar.mockResolvedValue({ ...result, offers: result.offers });
    selected.set({
      ...SAMPLE_PRODUCTS[0],
      id: 'shirt',
      category: 'Fashion & Accessories',
      demo: false,
    });
    TestBed.tick();
    await settle();
    expect(similar).not.toHaveBeenCalled();
    view.showSimilar();
    TestBed.tick();
    await settle();
    expect(similar).toHaveBeenCalledTimes(1);
    expect(view.similarOffers()).toHaveLength(1);
    expect(view.similarOffers()[0].match).toBe('alternative');
    expect(view.similarOffers()[0].comparable).toBe(false);
    expect(view.offers()[0].match).toBe('model');
    selected.set({ ...SAMPLE_PRODUCTS[0], id: 'next', demo: false });
    TestBed.tick();
    await settle();
    expect(similar.mock.calls[0][1].aborted).toBe(true);
    expect(similar).toHaveBeenCalledTimes(1);
    view.showSimilar();
    TestBed.tick();
    expect(similar).toHaveBeenCalledTimes(2);
  });

  it('loads recorded prices from a successful search without creating demo history', async () => {
    const { selected, search, view } = setup();
    const row = {
      listingId: 'listing',
      retailer: 'Store A',
      title: 'Model A',
      price: 11000,
      observedAt: new Date().toISOString(),
    };
    search.mockResolvedValue({ ...result, observations: [row] });
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false, history: [] });
    TestBed.tick();
    await settle();
    expect(view.observations()).toEqual([row]);
    expect(view.lowest()).toBe(11000);
    expect(selected()?.history).toEqual([]);
  });

  it('ignores cheaper unconfirmed listings in the best price and savings', async () => {
    const { selected, search, view } = setup();
    const model = { ...result.offers[0], match: 'model' as const, comparable: true };
    const dearer = { ...model, price: 13345 };
    const possible = { ...model, match: 'possible' as const, comparable: false };
    const unknown = { ...model, comparable: false, price: 100 };
    search.mockResolvedValue({ ...result, offers: [model, dearer, possible, unknown] });
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false });
    TestBed.tick();
    await settle();
    expect(view.best()).toBe(model.price);
    expect(view.bestPrice().level).toBe('confirmed');
    expect(view.isBest(model)).toBe(true);
    expect(view.isBest(unknown)).toBe(false);
    expect(view.savings()).toBe(1000);
    expect(view.isBest(possible)).toBe(false);
    expect(view.offerGroups().map((group) => group.label)).toEqual([
      'Model-matched titles',
      'Unverified listings',
    ]);
  });

  it('highlights the cheapest same-model listing when none is confirmed, ignoring suspiciously cheap ones', async () => {
    const { selected, search, view } = setup();
    const row = (price: number, match: 'model' | 'possible' = 'model') => ({ ...result.offers[0], price, match, comparable: false });
    search.mockResolvedValue({ ...result, offers: [row(2191), row(2432), row(16499), row(17500), row(19592), row(22990), row(9000, 'possible')] });
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false });
    TestBed.tick();
    await settle();
    expect(view.best()).toBe(16499);
    expect(view.bestPrice()).toMatchObject({ level: 'model', skipped: 2 });
    expect(view.offers().filter((offer) => view.isBest(offer)).map((offer) => offer.price)).toEqual([16499]);
    expect(view.savings()).toBeNull();
  });

  it('aborts a closed product and ignores its late response', async () => {
    const { selected, search, view } = setup();
    let resolve!: (value: ShoppingResult) => void;
    search.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false });
    TestBed.tick();
    selected.set(null);
    TestBed.tick();
    expect(search.mock.calls[0][1].aborted).toBe(true);
    resolve(result);
    await settle();
    expect(view.offers()).toEqual([]);
    expect(view.prices()).toBeNull();
  });
  it('keeps alternatives visible when exact search fails, and retries them independently', async () => {
    const { selected, search, similar, view } = setup();
    search.mockRejectedValue(new Error('Exact search unavailable'));
    similar.mockResolvedValue(result);
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false });
    view.showSimilar();
    TestBed.tick();
    await settle();
    expect(view.pricesError()).toBe('Exact search unavailable');
    expect(view.similarOffers()).toHaveLength(1);
    view.retrySimilar();
    TestBed.tick();
    await settle();
    expect(similar).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenCalledTimes(1);
    selected.set(null);
    TestBed.tick();
    expect(similar.mock.calls[1][1].aborted).toBe(true);
    expect(view.similarOffers()).toEqual([]);
  });
  it('shows failures and permits an explicit retry', async () => {
    const { selected, search, view } = setup();
    search.mockRejectedValueOnce(new Error('Quota reached')).mockResolvedValueOnce(result);
    selected.set({ ...SAMPLE_PRODUCTS[0], demo: false });
    TestBed.tick();
    await settle();
    expect(view.pricesError()).toBe('Quota reached');
    view.retryPrices();
    TestBed.tick();
    await settle();
    expect(view.pricesError()).toBe('');
    expect(view.offers()).toEqual(result.offers);
  });
});
