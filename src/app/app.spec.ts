import { HistoryApi } from './services/history-api';
import { createHistoryApiStub } from './testing/history-api-stub';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { ProductStore } from './services/product-store';
import { SAMPLE_PRODUCTS } from './data/sample-products';
import { Theme } from './services/theme';
import { AuthService } from './services/auth';
import { createAuthStub } from './testing/auth-stub';
import { SavedProductsApi } from './services/saved-products-api';
import { createSavedApiStub } from './testing/saved-api-stub';
import { ShoppingApi } from './services/shopping-api';
import { VisualMatches } from './components/visual-matches/visual-matches';
import { vi } from 'vitest';

describe('SnapCompare shopping flows', () => {
  beforeEach(async () => {
    localStorage.clear();
    // jsdom does not implement the browser's native dialog methods.
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () {
        this.setAttribute('open', '');
      };
      HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      };
    }
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: createAuthStub() },
        { provide: SavedProductsApi, useValue: createSavedApiStub() },
        { provide: HistoryApi, useValue: createHistoryApiStub() },
        {
          provide: ShoppingApi,
          useValue: {
            search: async () => ({
              offers: [],
              currency: 'INR',
              checkedAt: new Date().toISOString(),
            }),
          },
        },
      ],
    }).compileComponents();
  });

  it('renders the discovery page and navigates to the saved empty state', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('h1').textContent).toContain('Discover products.');
    await router.navigateByUrl('/saved');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Your next great find belongs here.');
  });

  it('keeps automatic image results and price comparison in the same Insights dialog', async () => {
    const encode = vi.spyOn(VisualMatches.prototype as any, 'compressedPhoto').mockResolvedValue({ mimeType: 'image/jpeg', data: '/9j/' });
    const originalFetch = globalThis.fetch;
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ candidates: [
      { title: 'Navy contrast hoodie', retailer: 'Store', url: 'https://example.com/products/hoodie', price: { amount: 1299, currency: 'INR', checkedAt: new Date().toISOString() } },
    ] })));
    globalThis.fetch = fetch;
    try {
      (TestBed.inject(AuthService) as unknown as ReturnType<typeof createAuthStub>).user.set({ uid: 'photo-user', name: 'Photo user', email: 'photo@example.com', emailVerified: true });
      const fixture = TestBed.createComponent(App);
      const store = TestBed.inject(ProductStore);
      const priceSearch = vi.spyOn(TestBed.inject(ShoppingApi), 'search');
      store.startPhoto('data:image/jpeg;base64,/9j/');
      await fixture.whenStable();
      await expect.poll(() => fixture.nativeElement.textContent.includes('Navy contrast hoodie')).toBe(true);
      fixture.detectChanges();
      const dialog = fixture.nativeElement.querySelector('dialog[open]');
      const photoResults = dialog.querySelector('app-visual-matches');
      expect(photoResults.closest('details.insight-section')).toBeNull();
      expect(photoResults.compareDocumentPosition(dialog.querySelector('details.insight-section')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(dialog.getAttribute('aria-label')).toBe('Product Insights');
      expect(fixture.nativeElement.querySelectorAll('dialog[open]').length).toBe(1);
      expect(dialog.querySelector('.photo-details')).not.toBeNull();
      expect(dialog.querySelector('.summary-grid')).not.toBeNull();
      expect(dialog.textContent).not.toContain('Potential savings');
      expect(priceSearch).not.toHaveBeenCalled();
      const draft = { name: 'Navy hoodie', brand: 'Guessed brand', model: 'Guessed model', variant: 'Guessed variant', category: 'Fashion & Accessories' as const, specs: [] };
      store.updatePhoto(store.selected()!.id, draft);
      await fixture.whenStable();
      dialog.querySelector('app-visual-matches article button').click();
      await fixture.whenStable();
      expect(store.selected()?.name).toBe('Navy contrast hoodie');
      expect(store.selected()?.brand).toBe('');
      expect(store.selected()?.model).toBe('');
      expect(store.selected()?.variant).toBe('');
      expect(store.selected()?.selectedCandidate?.url).toBe('https://example.com/products/hoodie');
      expect(dialog.querySelector('.offer-row').textContent).toContain('1,299');
      expect(dialog.querySelector('app-observed-history svg circle')).not.toBeNull();
      expect(dialog.querySelector('.summary-grid')).not.toBeNull();
      expect(dialog.textContent).toContain('LOWEST PRICE');
      expect(dialog.textContent).not.toContain('BEST PRICE');
      expect(priceSearch).toHaveBeenCalledWith(expect.objectContaining({ name: 'Navy contrast hoodie', model: '', brand: '' }), expect.any(AbortSignal), false);
      expect(fixture.nativeElement.querySelector('dialog[open]')).toBe(dialog);
      expect(dialog.querySelector('app-visual-matches')).toBe(photoResults);
      expect(dialog.querySelector('.summary-grid')).not.toBeNull();
      expect(dialog.textContent).toContain('Compare prices');
      expect(dialog.textContent).toContain('retailer price candidates');
      expect(dialog.querySelector('.offer-row').textContent).toContain('1,299');
      expect(dialog.textContent).toContain('Similar products');
      expect(fetch).toHaveBeenCalledTimes(1);
      store.selected.set(null);
      await TestBed.inject(Router).navigateByUrl('/history');
      await fixture.whenStable();
      expect(fixture.nativeElement.querySelector('app-collection').textContent).toContain('Navy contrast hoodie');
    } finally {
      globalThis.fetch = originalFetch;
      encode.mockRestore();
    }
  });

  it('switches themes through the header and restores the saved preference', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const dark: HTMLButtonElement = fixture.nativeElement.querySelector('[aria-label="Dark mode"]');
    const light: HTMLButtonElement = fixture.nativeElement.querySelector(
      '[aria-label="Light mode"]',
    );
    dark.click();
    await fixture.whenStable();
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(dark.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('snapcompare.theme')).toBe('dark');
    const restored = TestBed.runInInjectionContext(() => new Theme());
    expect(restored.mode()).toBe('dark');
    light.click();
    await fixture.whenStable();
    expect(document.documentElement.dataset['theme']).toBe('light');
    expect(light.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('snapcompare.theme')).toBe('light');
  });

  it('shows real empty states for manually added products instead of example offers', async () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(ProductStore);
    store.confirm(
      {
        name: 'My washing machine',
        brand: 'Example brand',
        model: 'ABC123',
        variant: '7kg',
        category: 'Home Appliances',
      },
      [{ label: 'Capacity', value: '7kg' }],
    );
    await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector('dialog[aria-label="Product Insights"]');
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('My washing machine');
    expect(dialog.textContent).toContain('No matching offers');
    expect(dialog.textContent).toContain('Price history not available yet');
    expect(dialog.textContent).toContain('7kg');
    expect(dialog.querySelectorAll('.offer-row').length).toBe(0);
    expect(dialog.querySelector('app-price-chart')).toBeNull();
    expect(store.history()).toEqual([]); // Guests browse without recording account history.
  });

  it('saves searched products and restores them after reload without illustrative prices', async () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(ProductStore);
    store.open({ ...SAMPLE_PRODUCTS[0], demo: false, offers: [], history: [], analysis: undefined });
    await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector('dialog[aria-label="Product Insights"]');
    expect(dialog.textContent).not.toContain('illustrative');
    expect(dialog.querySelectorAll('.offer-row').length).toBe(0);
    dialog.querySelector('button[aria-label="Save product"]').click();
    await fixture.whenStable();
    store.clearHistory();
    expect(store.saved().length).toBe(1);
    expect(TestBed.runInInjectionContext(() => new ProductStore()).saved()[0].name).toBe(
      'Samsung Galaxy S24',
    );
    await TestBed.inject(Router).navigateByUrl('/saved');
    store.selected.set(null);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-collection').textContent).toContain(
      'Samsung Galaxy S24',
    );
  });

  it('updates confirmation fields for the selected category and validates the product name', async () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(ProductStore);
    store.begin('', 'Laptops');
    await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector(
      'dialog[aria-label="Confirm product details"]',
    );
    expect(dialog.textContent).toContain('Processor');
    const select: HTMLSelectElement = dialog.querySelector('select');
    select.value = 'Shoes';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(dialog.textContent).toContain('Material');
    expect(dialog.textContent).not.toContain('Processor');
    dialog
      .querySelector('form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(dialog.textContent).toContain('Add a product name to continue.');
    expect(store.selected()).toBeNull();
  });

  it('prefills AI suggestions, requires confirmation, and leaves offers and history empty', async () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(ProductStore);
    store.draft.set({
      name: 'Sony WH-1000XM5',
      brand: 'Sony',
      model: 'WH-1000XM5',
      variant: '',
      category: 'Headphones',
      recognition: 'identified',
      specs: [{ label: 'Color', value: 'Black' }],
    });
    await fixture.whenStable();
    expect(store.selected()).toBeNull();
    const dialog = fixture.nativeElement.querySelector(
      'dialog[aria-label="Confirm product details"]',
    );
    expect(dialog.querySelector('input[name="name"]').value).toBe('Sony WH-1000XM5');
    expect(dialog.querySelector('input[name="Color"]').value).toBe('Black');
    expect(dialog.textContent).toContain('Check the model and variant');
    dialog.querySelector('input[name="name"]').value = 'Corrected headphones';
    dialog.querySelector('input[name="name"]').dispatchEvent(new Event('input'));
    dialog
      .querySelector('form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(store.selected()?.name).toBe('Corrected headphones');
    expect(store.selected()?.specs).toEqual([{ label: 'Color', value: 'Black' }]);
    expect(store.selected()?.offers).toEqual([]);
    expect(store.selected()?.history).toEqual([]);
    expect(store.selected()).not.toHaveProperty('recognition');
  });

  it('renders returned retailer prices and real links without changing stored product metadata', async () => {
    TestBed.inject(ShoppingApi).search = async () => ({
      currency: 'INR',
      checkedAt: new Date().toISOString(),
      offers: [
        {
          retailer: 'Retailer A',
          price: 24999,
          title: 'Sony WH-1000XM5',
          delivery: 'Check listing',
          url: 'https://example.com/headphones',
          linkType: 'retailer',
          thumbnail: 'https://images.example.com/headphones.png',
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(ProductStore);
    store.open({ ...SAMPLE_PRODUCTS[1], demo: false, offers: [], history: [] });
    await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector('dialog[aria-label="Product Insights"]');
    expect(dialog.textContent).toContain('Retailer A');
    expect(dialog.textContent).toContain('24,999');
    const link = dialog.querySelector('a.deal-button');
    expect(link.href).toBe('https://example.com/headphones');
    expect(link.rel).toContain('noopener');
    expect(link.textContent).toContain('Visit site');
    expect(dialog.querySelector('.offer-product-image img').src).toBe(
      'https://images.example.com/headphones.png',
    );
    dialog.querySelector('.offer-product-image img').dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(dialog.querySelector('.offer-product-image img')).toBeNull();
    expect(dialog.querySelector('.offer-product-image app-icon')).not.toBeNull();
    expect(dialog.textContent).toContain('Google Shopping via SerpApi');
    expect(dialog.textContent).not.toContain('Example offer');
    expect(store.selected()?.offers).toEqual([]);
    expect(store.selected()?.history).toEqual([]);
  });

  it('does not replace a missing Myntra product URL with the store homepage', async () => {
    TestBed.inject(ShoppingApi).search = async () => ({
      currency: 'INR',
      checkedAt: new Date().toISOString(),
      offers: [
        {
          retailer: 'Myntra',
          title: 'Red V-neck Jersey T-shirt',
          price: 499,
          delivery: 'Check listing',
          url: 'https://www.google.com/search?q=jersey',
          linkType: 'shopping',
          retailerToken: 'signed-token',
          storeUrl: 'https://www.myntra.com/',
          match: 'alternative',
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(ProductStore);
    store.open({
      ...SAMPLE_PRODUCTS[0],
      name: 'Red V-neck Jersey T-shirt',
      category: 'Fashion & Accessories',
      demo: false,
      offers: [],
      history: [],
    });
    await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector('dialog[aria-label="Product Insights"]');
    const button = dialog.querySelector('a.deal-button');
    expect(button.href).toContain('/api/products/visit/signed-token');
    expect(button.textContent).toContain('Visit site');
    expect(dialog.textContent).not.toContain('Opens retailer homepage');
    expect(dialog.querySelector('a.browse-retailer')).toBeNull();
  });

  it('shows brand prices and a horizontal similar-product row automatically without replacing the original list', async () => {
    const api = TestBed.inject(ShoppingApi);
    api.search = async () => ({
      currency: 'INR',
      checkedAt: new Date().toISOString(),
      offers: [
        {
          retailer: 'ZARA India',
          title: 'Zara Interlock T-shirt',
          price: 1350,
          delivery: 'Check listing',
          officialBrand: true,
          match: 'possible',
          comparable: false,
          storeUrl: 'https://www.zara.com/in/',
        },
      ],
    });
    api.similar = async () => ({
      currency: 'INR',
      checkedAt: new Date().toISOString(),
      offers: [
        {
          retailer: 'Myntra',
          title: 'Red Jersey T-shirt',
          price: 499,
          delivery: 'Check listing',
          thumbnail: 'https://images.example.com/shirt.png',
          storeUrl: 'https://www.myntra.com/',
          match: 'alternative',
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(ProductStore);
    store.open({
      ...SAMPLE_PRODUCTS[0],
      name: 'Zara Red T-Shirt',
      brand: 'Zara',
      model: '',
      category: 'Fashion & Accessories',
      demo: false,
      offers: [],
      history: [],
    });
    await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector('dialog[aria-label="Product Insights"]');
    expect(dialog.querySelector('.offer-list').textContent).toContain('ZARA India');
    expect(dialog.querySelector('.offer-list').textContent).not.toContain('Myntra');
    expect(dialog.textContent).toContain('Original-brand listings');
    expect(dialog.querySelectorAll('.similar-track .similar-card')).toHaveLength(1);
    expect(dialog.querySelector('.similar-card').textContent).toContain('Myntra');
    expect(dialog.querySelector('.similar-card img').src).toBe(
      'https://images.example.com/shirt.png',
    );
    expect(dialog.textContent).not.toContain('Find similar styles');
  });

  it('does not persist uploaded screenshots', () => {
    const store = TestBed.inject(ProductStore);
    store.confirm(
      {
        name: 'Private product',
        brand: '',
        model: '',
        variant: '',
        category: 'Other',
        image: 'data:image/png;base64,private-image',
      },
      [],
    );
    store.toggleSave(store.selected()!);
    expect(localStorage.getItem('snapcompare.saved')).not.toContain('private-image');
    expect(store.selected()?.image).toContain('private-image');
  });
});
