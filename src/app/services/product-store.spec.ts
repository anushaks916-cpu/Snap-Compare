import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from '../app';
import { ProductStore } from './product-store';
import { AuthService } from './auth';
import { SavedProductsApi, SavedApiError } from './saved-products-api';
import { createAuthStub } from '../testing/auth-stub';
import { createSavedApiStub } from '../testing/saved-api-stub';
import { SAMPLE_PRODUCTS as TEST_PRODUCTS } from '../data/sample-products';
const SAMPLE_PRODUCTS = TEST_PRODUCTS.map((product) => ({ ...product, demo: false, offers: [], history: [], analysis: undefined, pros: [] }));
import { Product } from '../models/product';
import { vi } from 'vitest';
import { HistoryApi } from './history-api';
import { createHistoryApiStub } from '../testing/history-api-stub';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
describe('Saved-product synchronization', () => {
  let historyApi: ReturnType<typeof createHistoryApiStub>;
  let auth: ReturnType<typeof createAuthStub>, api: ReturnType<typeof createSavedApiStub>;
  beforeEach(async () => {
    localStorage.clear();
    historyApi = createHistoryApiStub();
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
      HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
    }
    auth = createAuthStub();
    api = createSavedApiStub();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: SavedProductsApi, useValue: api },
        { provide: HistoryApi, useValue: historyApi },
      ],
    }).compileComponents();
  });
  async function setup() {
    const fixture = TestBed.createComponent(App),
      store = TestBed.inject(ProductStore);
    await fixture.whenStable();
    return { fixture, store };
  }
  const user = (uid: string) => ({
    uid,
    name: `Shopper ${uid}`,
    email: `${uid}@example.com`,
    emailVerified: true,
  });
  it('keeps one selected photo session through recognition and confirmation, and ignores closed sessions', async () => {
    const { store } = await setup();
    const image = 'data:image/png;base64,photo';
    const id = store.startPhoto(image);
    expect(store.selected()?.id).toBe(id);
    expect(store.selected()?.photoDetailsPending).toBe(true);
    const draft = { name: 'Navy hoodie', brand: '', model: '', variant: '', category: 'Fashion & Accessories' as const, image, specs: [{ label: 'Color', value: 'Navy' }] };
    store.updatePhoto(id, draft);
    expect(store.selected()?.recognitionLoading).toBe(false);
    expect(store.draft()).toBeNull();
    store.confirmPhoto(draft);
    expect(store.selected()?.id).toBe(id);
    expect(store.selected()?.photoDetailsPending).toBe(false);
    expect(store.selected()?.imageSearch).toBe(true);
    store.selected.set(null);
    store.updatePhoto(id, draft);
    expect(store.selected()).toBeNull();
  });
  it('records image-discovered products and chosen listings in browsing history without requiring confirmation', async () => {
    auth.user.set(user('a'));
    const { store, fixture } = await setup();
    const id = store.startPhoto('data:image/jpeg;base64,/9j/');
    store.updatePhoto(id, { name: 'OnePlus N6', brand: 'OnePlus', model: 'N6', variant: '', category: 'Mobiles' });
    expect(store.history()[0].name).toBe('OnePlus N6');
    const candidate = { title: 'OnePlus N6 | 4GB+128GB | Midnight Green', retailer: 'OnePlus', url: 'https://example.com/products/oneplus-n6' };
    store.selectPhotoCandidate(candidate);
    expect(store.history()).toHaveLength(1);
    expect(store.history()[0].selectedCandidate?.url).toBe(candidate.url);
    await fixture.whenStable();
    const restored = TestBed.runInInjectionContext(() => new ProductStore());
    await fixture.whenStable();
    expect(restored.history()).toHaveLength(1);
    expect(restored.history()[0].name).toBe('OnePlus N6');
    expect(restored.history()[0].image).toBe('data:image/jpeg;base64,/9j/');
    expect(restored.history()[0].selectedCandidate?.url).toBe(candidate.url);
  });
  it('detects the selected garment category even when recognition has not completed', async () => {
    const { store } = await setup();
    store.startPhoto('data:image/jpeg;base64,/9j/');
    expect(store.selected()?.category).toBe('Other');
    store.selectPhotoCandidate({ title: 'Navy colourblock hoodie | Shop India', retailer: 'Store', url: 'https://example.com/products/hoodie' });
    expect(store.selected()?.category).toBe('Fashion & Accessories');
    expect(store.selected()?.name).toBe('Navy colourblock hoodie');
    expect(store.selected()?.photoDetailsPending).toBe(false);
    expect(store.selected()?.model).toBe('');
  });
  it('preserves explicit OnePlus model, RAM, storage and colour when an image result is selected', async () => {
    const { store } = await setup();
    store.startPhoto('data:image/jpeg;base64,/9j/');
    store.selectPhotoCandidate({ title: "OnePlus N6 | 4GB+128GB | Midnight Green | Segment's Biggest ...", retailer: 'OnePlus', url: 'https://example.com/products/oneplus-n6' });
    expect(store.selected()?.category).toBe('Mobiles');
    expect(store.selected()?.model).toBe('N6');
    expect(store.selected()?.brand).toBe('OnePlus');
    expect(store.selected()?.specs).toEqual([{ label: 'RAM', value: '4GB' }, { label: 'Storage', value: '128GB' }, { label: 'Color', value: 'Midnight Green' }]);
    expect(store.selected()?.photoDetailsPending).toBe(false);
  });
  it('repairs an older OnePlus selection when the same image result is selected again', async () => {
    const { store } = await setup();
    const candidate = { title: 'OnePlus N6 | 4GB+128GB | Midnight Green', retailer: 'OnePlus', url: 'https://example.com/products/n6' };
    store.selected.set({ ...SAMPLE_PRODUCTS[0], model: '', specs: [], variant: '', demo: false, imageSearch: true, photoDetailsPending: true, selectedCandidate: candidate });
    store.selectPhotoCandidate(candidate);
    expect(store.selected()?.model).toBe('N6');
    expect(store.selected()?.category).toBe('Mobiles');
    expect(store.selected()?.photoDetailsPending).toBe(false);
    expect(store.selected()?.specs).toContainEqual({ label: 'Storage', value: '128GB' });
  });
  it('keeps guest saves local and strips screenshots from browser storage', async () => {
    const { store } = await setup();
    await store.toggleSave({ ...SAMPLE_PRODUCTS[0], image: 'data:image/png;base64,private-image' });
    expect(store.saved().length).toBe(1);
    expect(api.save).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();
    expect(localStorage.getItem('snapcompare.saved')).not.toContain('private-image');
  });
  it('does not open, save or restore legacy demo products', async () => {
    const { store } = await setup();
    const demo = { ...SAMPLE_PRODUCTS[0], demo: true };
    store.open(demo);
    await store.toggleSave(demo);
    expect(store.selected()).toBeNull();
    expect(store.saved()).toEqual([]);
    localStorage.setItem('snapcompare.saved', JSON.stringify([demo]));
    localStorage.setItem('snapcompare.history', JSON.stringify([demo]));
    const restored = TestBed.runInInjectionContext(() => new ProductStore());
    expect(restored.saved()).toEqual([]);
    expect(restored.history()).toEqual([]);
  });
  it('removes account history and its preview without removing saved products', async () => {
    auth.user.set(user('a'));
    const { store, fixture } = await setup();
    store.open({ ...SAMPLE_PRODUCTS[0], image: 'preview' });
    store.open(SAMPLE_PRODUCTS[1]);
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    await store.removeFromHistory(SAMPLE_PRODUCTS[0].id);
    expect(store.history().map(item => item.id)).toEqual([SAMPLE_PRODUCTS[1].id]);
    expect(store.saved()[0].id).toBe(SAMPLE_PRODUCTS[0].id);
    const restored = TestBed.runInInjectionContext(() => new ProductStore());
    await fixture.whenStable();
    expect(restored.history().map(item => item.id)).toEqual([SAMPLE_PRODUCTS[1].id]);
    await restored.clearHistory();
    expect(historyApi.accounts.get('a')).toBeUndefined();
  });
  it('never imports shared browser history and clears account history on logout and switching', async () => {
    localStorage.setItem('snapcompare.history', JSON.stringify([SAMPLE_PRODUCTS[0]]));
    const { store, fixture } = await setup();
    store.open(SAMPLE_PRODUCTS[0]);
    expect(store.history()).toEqual([]);
    expect(historyApi.save).not.toHaveBeenCalled();
    historyApi.accounts.set('a', [{ ...SAMPLE_PRODUCTS[0], image: 'account-a-preview' }]);
    historyApi.accounts.set('b', [SAMPLE_PRODUCTS[1]]);
    auth.user.set(user('a'));
    await fixture.whenStable();
    expect(store.history()[0].image).toBe('account-a-preview');
    auth.user.set(user('b'));
    expect(store.history()).toEqual([]);
    await fixture.whenStable();
    expect(store.history()[0].id).toBe(SAMPLE_PRODUCTS[1].id);
    auth.user.set(null);
    expect(store.history()).toEqual([]);
    await fixture.whenStable();
    expect(store.selected()).toBeNull();
  });
  it('ignores a late history response belonging to the previous account', async () => {
    const late = deferred<Product[]>();
    historyApi.list.mockImplementation(async uid => uid === 'a' ? late.promise : [SAMPLE_PRODUCTS[1]]);
    auth.user.set(user('a'));
    const { store, fixture } = await setup();
    auth.user.set(user('b'));
    await fixture.whenStable();
    late.resolve([{ ...SAMPLE_PRODUCTS[0], image: 'private-a' }]);
    await fixture.whenStable();
    expect(store.history().map(item => item.id)).toEqual([SAMPLE_PRODUCTS[1].id]);
  });
  it('restores a saved retailer listing after reload without keeping the photo or old listing price', async () => {
    const { store } = await setup();
    const reference = { title: 'OnePlus N6 4GB 128GB Midnight', retailer: 'Store', url: 'https://example.com/products/n6?variant=4-128' };
    await store.toggleSave({ ...SAMPLE_PRODUCTS[0], id: 'n6-listing', demo: false, model: '', offers: [], history: [], image: 'private-photo', imageSearch: true, selectedCandidate: { ...reference, thumbnail: 'https://example.com/photo.jpg', price: { amount: 13999, currency: 'INR', checkedAt: new Date().toISOString() } } });
    const stored = JSON.parse(localStorage.getItem('snapcompare.saved')!)[0];
    expect(stored.selectedCandidate).toEqual(reference);
    expect(stored.image).toBeUndefined();
    const restored = TestBed.runInInjectionContext(() => new ProductStore());
    TestBed.tick();
    expect(restored.saved()[0].selectedCandidate).toEqual(reference);
    expect(restored.saved()[0].imageSearch).toBe(true);
    expect(restored.saved()[0].image).toBeUndefined();
  });
  it('does not claim a device save or removal succeeded when browser storage rejects the write', async () => {
    const { store } = await setup();
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    });
    try {
      await store.toggleSave(SAMPLE_PRODUCTS[1]);
      expect(store.saved().map((p) => p.id)).toEqual([SAMPLE_PRODUCTS[0].id]);
      expect(store.notice()).toContain('could not update');
      await store.toggleSave(SAMPLE_PRODUCTS[0]);
      expect(store.saved().map((p) => p.id)).toEqual([SAMPLE_PRODUCTS[0].id]);
    } finally {
      write.mockRestore();
    }
  });

  it('loads only the signed-in account and does not automatically import guest products', async () => {
    const { fixture, store } = await setup();
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    api.accounts.set('a', [SAMPLE_PRODUCTS[1]]);
    auth.user.set(user('a'));
    await fixture.whenStable();
    expect(store.saved().map((p) => p.id)).toEqual([SAMPLE_PRODUCTS[1].id]);
    expect(store.guestCount()).toBe(1);
    expect(api.importGuest).not.toHaveBeenCalled();
    auth.user.set(null);
    await fixture.whenStable();
    expect(store.saved().map((p) => p.id)).toEqual([SAMPLE_PRODUCTS[0].id]);
  });
  it('does not report a failed cloud save as saved or overwrite device saves', async () => {
    const { fixture, store } = await setup();
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    auth.user.set(user('a'));
    await fixture.whenStable();
    api.save.mockRejectedValueOnce(new SavedApiError('UNAVAILABLE', 'Sync unavailable.'));
    await store.toggleSave(SAMPLE_PRODUCTS[1]);
    expect(store.saved()).toEqual([]);
    expect(store.notice()).toBe('Sync unavailable.');
    expect(store.guestCount()).toBe(1);
    expect(store.isSaving(SAMPLE_PRODUCTS[1].id)).toBe(false);
    await store.toggleSave(SAMPLE_PRODUCTS[1]);
    expect(store.saved()[0].id).toBe(SAMPLE_PRODUCTS[1].id);
  });
  it('clears device saves only after an explicitly confirmed successful import', async () => {
    const { fixture, store } = await setup();
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    auth.user.set(user('a'));
    await fixture.whenStable();
    api.importGuest.mockRejectedValueOnce(new SavedApiError('UNAVAILABLE', 'Import unavailable.'));
    await store.importGuestSaves();
    expect(store.guestCount()).toBe(1);
    expect(JSON.parse(localStorage.getItem('snapcompare.saved')!).length).toBe(1);
    await store.importGuestSaves();
    expect(store.guestCount()).toBe(0);
    expect(store.saved()[0].id).toBe(SAMPLE_PRODUCTS[0].id);
    expect(localStorage.getItem('snapcompare.saved')).toBe('[]');
  });
  it('ignores late list responses from the previous account', async () => {
    const first = deferred<Product[]>();
    api.list.mockImplementation(async (uid) =>
      uid === 'a' ? first.promise : [SAMPLE_PRODUCTS[1]],
    );
    const { fixture, store } = await setup();
    auth.user.set(user('a'));
    await fixture.whenStable();
    expect(store.syncLoading()).toBe(true);
    auth.user.set(user('b'));
    expect(store.saved()).toEqual([]);
    await fixture.whenStable();
    first.resolve([SAMPLE_PRODUCTS[0]]);
    await fixture.whenStable();
    expect(store.saved().map((p) => p.id)).toEqual([SAMPLE_PRODUCTS[1].id]);
  });
  it('aborts and ignores late saves after an account change, including repeated clicks', async () => {
    const result = deferred<Product>();
    const { fixture, store } = await setup();
    auth.user.set(user('a'));
    await fixture.whenStable();
    api.save.mockImplementationOnce(() => result.promise);
    const saving = store.toggleSave(SAMPLE_PRODUCTS[0]);
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    expect(api.save).toHaveBeenCalledTimes(1);
    const signal = api.save.mock.calls[0][2];
    api.accounts.set('b', [SAMPLE_PRODUCTS[1]]);
    auth.user.set(user('b'));
    await fixture.whenStable();
    expect(signal.aborted).toBe(true);
    result.resolve(SAMPLE_PRODUCTS[0]);
    await saving;
    expect(store.saved().map((p) => p.id)).toEqual([SAMPLE_PRODUCTS[1].id]);
  });
  it('leaves guest saves intact if the account changes during an import', async () => {
    const { fixture, store } = await setup();
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    auth.user.set(user('a'));
    await fixture.whenStable();
    const result = deferred<Product[]>();
    api.importGuest.mockImplementationOnce(() => result.promise);
    const importing = store.importGuestSaves();
    auth.user.set(user('b'));
    await fixture.whenStable();
    result.resolve([SAMPLE_PRODUCTS[0]]);
    await importing;
    expect(store.guestCount()).toBe(1);
    expect(store.saved()).toEqual([]);
  });
  it('shows a retriable load failure without falling back to guest data', async () => {
    const { fixture, store } = await setup();
    await store.toggleSave(SAMPLE_PRODUCTS[0]);
    api.list.mockRejectedValueOnce(new SavedApiError('UNAVAILABLE', 'Server unavailable.'));
    auth.user.set(user('a'));
    await fixture.whenStable();
    expect(store.syncError()).toBe('Server unavailable.');
    expect(store.saved()).toEqual([]);
    expect(store.canSave()).toBe(false);
    store.open(SAMPLE_PRODUCTS[0]);
    await fixture.whenStable();
    const footer = fixture.nativeElement.querySelector('app-product-insights .insights-footer');
    expect(footer.textContent).toContain('Server unavailable.');
    const retry = [...footer.querySelectorAll('button')].find((button: any) =>
      button.textContent.includes('Retry account saves'),
    ) as HTMLButtonElement;
    expect(retry).toBeDefined();
    expect(retry.disabled).toBe(false);
    api.accounts.set('a', [SAMPLE_PRODUCTS[1]]);
    retry.click();
    await fixture.whenStable();
    expect(store.syncError()).toBe('');
    expect(store.saved()[0].id).toBe(SAMPLE_PRODUCTS[1].id);
    expect(store.guestCount()).toBe(1);
  });
});
