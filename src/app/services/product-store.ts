import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { CATEGORIES, DraftProduct, Product } from '../models/product';
import { MAX_GUEST_SAVES } from '../models/saved-product';
import { AuthService } from './auth';
import { SavedProductsApi, savedError } from './saved-products-api';
import type { VisualCandidate } from '../models/visual-candidate';
import { productDestination } from '../models/retailer-url';
import { categoryFromTitle, explicitBrandFromTitle, explicitProductDetails } from '../models/product-category';
import { savedListingReference } from '../models/saved-product';
import { HistoryApi } from './history-api';

@Injectable({ providedIn: 'root' })
export class ProductStore {
  private readonly auth = inject(AuthService);
  private readonly api = inject(SavedProductsApi);
  private readonly historyApi = inject(HistoryApi);
  readonly historyLoading = signal(false);
  readonly historyError = signal('');
  private historyQueue: Promise<void> = Promise.resolve();
  private historyRevision = 0;

  readonly selected = signal<Product | null>(null);
  readonly interaction = signal(0);
  readonly draft = signal<DraftProduct | null>(null);
  private readonly historyState = signal<{uid: string | null; items: Product[]}>({uid: null, items: []});
  readonly history = computed(() => !this.auth.loading() && this.accountUid() && this.historyState().uid === this.accountUid() ? this.historyState().items : []);
  private readonly guestSaved = signal<Product[]>(this.restore('snapcompare.saved'));
  private readonly cloud = signal<{ uid: string | null; items: Product[]; ready: boolean }>({
    uid: null,
    items: [],
    ready: false,
  });
  readonly accountUid = computed(() => this.auth.user()?.uid || null);
  readonly signedIn = computed(() => !!this.accountUid());
  readonly guestCount = computed(() => this.guestSaved().length);
  readonly saved = computed(() =>
    this.auth.loading()
      ? []
      : this.accountUid()
        ? this.cloud().uid === this.accountUid()
          ? this.cloud().items
          : []
        : this.guestSaved(),
  );
  readonly selectedSaved = computed(() =>
    this.saved().some((product) => product.id === this.selected()?.id),
  );
  readonly syncLoading = signal(false);
  readonly syncError = signal('');
  readonly importing = signal(false);
  readonly pending = signal<ReadonlySet<string>>(new Set());
  readonly notice = signal('');
  readonly canSave = computed(
    () =>
      !this.auth.loading() &&
      !this.importing() &&
      (!this.accountUid() ||
        (this.cloud().uid === this.accountUid() &&
          this.cloud().ready &&
          !this.syncLoading() &&
          !this.syncError())),
  );
  private initializedUid: string | null | undefined;
  private epoch = 0;
  private controller = new AbortController();

  constructor() {
    effect((cleanup) => {
      const uid = this.auth.loading() ? undefined : this.accountUid();
      if (uid === undefined) return;
      const epoch = ++this.epoch,
        controller = new AbortController();
      this.controller = controller;
      cleanup(() => controller.abort());
      untracked(() => {
        this.historyState.set({ uid, items: [] });
        if (this.initializedUid !== undefined && this.initializedUid !== uid) {
          this.selected.set(null);
          this.draft.set(null);
        }
        this.initializedUid = uid;
        this.historyRevision++;
        this.historyQueue = Promise.resolve();
        this.historyError.set('');
        this.historyLoading.set(!!uid);
        if (uid) this.historyQueue = this.loadHistory(uid, epoch, controller.signal);
        this.cloud.set({ uid, items: [], ready: false });
        this.pending.set(new Set());
        this.importing.set(false);
        this.syncError.set('');
        this.notice.set('');
        this.syncLoading.set(!!uid);
        if (uid) void this.load(uid, epoch, controller.signal);
      });
    });
  }
  private current(uid: string, epoch: number) {
    return this.accountUid() === uid && this.epoch === epoch && !this.controller.signal.aborted;
  }
  private async load(uid: string, epoch: number, signal: AbortSignal) {
    try {
      const products = await this.api.list(uid, signal);
      if (this.current(uid, epoch)) {
        this.cloud.set({ uid, items: products.filter((product) => !product.demo), ready: true });
        this.syncError.set('');
      }
    } catch (error) {
      if (this.current(uid, epoch)) this.syncError.set(savedError(error));
    } finally {
      if (this.current(uid, epoch)) this.syncLoading.set(false);
    }
  }
  async retrySync() {
    const uid = this.accountUid();
    if (!uid || this.syncLoading() || this.pending().size || this.importing()) return;
    this.syncLoading.set(true);
    this.syncError.set('');
    await this.load(uid, this.epoch, this.controller.signal);
  }
  isSaving(id: string) {
    return this.pending().has(id);
  }
  begin(name = '', category: DraftProduct['category'] = 'Mobiles', image?: string) {
    this.interaction.update((value) => value + 1);
    this.draft.set({ name, brand: '', model: '', variant: '', category, image });
  }
  startPhoto(image: string) {
    this.interaction.update((value) => value + 1);
    this.draft.set(null);
    const product: Product = {
      id: crypto.randomUUID(), name: 'Searching by photo', image, imageSearch: true,
      photoDetailsPending: true, recognitionLoading: true,
      brand: '', model: '', variant: '', category: 'Other', art: 'image',
      specs: [], demo: false, offers: [], history: [], pros: [],
    };
    product.imageKey = product.id;
    this.selected.set(product);
    return product.id;
  }
  updatePhoto(id: string, draft: DraftProduct) {
    const product = this.selected();
    if (!product || product.id !== id || !product.photoDetailsPending) return;
    const updated = { ...product, ...draft, name: draft.name || 'Uploaded product',
      specs: draft.specs || [], art: this.artFor(draft.category), recognitionLoading: false };
    this.selected.set(updated);
    if (draft.name.trim()) this.rememberExplored(updated);
  }
  confirmPhoto(draft: DraftProduct) {
    const product = this.selected();
    if (!product?.photoDetailsPending || !draft.name.trim()) return;
    this.open({ ...product, ...draft, name: draft.name.trim(), specs: draft.specs || [],
      photoDetailsPending: false, recognitionLoading: false, art: this.artFor(draft.category) });
  }
  selectPhotoCandidate(candidate: VisualCandidate) {
    const product = this.selected();
    if (!product?.imageSearch || !candidate.title.trim() || !productDestination(candidate.url)) return;
    // A different listing must not inherit the photographed item's guessed brand, SKU or variant.
    const category = categoryFromTitle(candidate.title, product.category);
    const details = explicitProductDetails(candidate.title, category);
    const missingDetails = (!!details.model && !product.model) || details.specs.some((spec) => !product.specs.some((saved) => saved.label.toLowerCase() === spec.label.toLowerCase()));
    if (product.selectedCandidate?.url === candidate.url && !product.photoDetailsPending && !missingDetails) return;
    this.interaction.update((value) => value + 1);
    const selected: Product = { ...product, id: crypto.randomUUID(), name: candidate.title.split(/\s+[|–]\s+/)[0].slice(0, 160),
      category, art: this.artFor(category),
      brand: explicitBrandFromTitle(candidate.title), model: details.model, variant: '', specs: details.specs, selectedCandidate: candidate,
      photoDetailsPending: false, recognitionLoading: false, recognitionMessage: undefined,
      offers: [], history: [], pros: [], analysis: undefined, caution: undefined };
    this.selected.set(selected);
    this.rememberExplored(selected, !product.selectedCandidate ? product.id : undefined);
  }
  confirm(draft: DraftProduct, specs: Product['specs']) {
    const product: Product = {
      brand: draft.brand.trim(),
      model: draft.model.trim(),
      variant: draft.variant.trim(),
      category: draft.category,
      image: draft.image,
      name: draft.name.trim(),
      id: crypto.randomUUID(),
      art: this.artFor(draft.category),
      specs: specs.filter((spec) => spec.value.trim()),
      demo: false,
      offers: [],
      history: [],
      pros: [],
    };
    this.draft.set(null);
    this.open(product);
  }
  open(product: Product) {
    if (product.demo) return;
    this.interaction.update((value) => value + 1);
    this.selected.set(product);
    this.rememberExplored(product);
  }
  private rememberExplored(product: Product, replaceId?: string) {
    const sameListing = (item: Product) => !!product.selectedCandidate && item.selectedCandidate?.url === product.selectedCandidate.url && item.selectedCandidate?.title === product.selectedCandidate.title;
    const uid = this.accountUid();
    if (!uid || this.auth.loading()) return;
    const historyProduct = { ...product, photoDetailsPending: false, recognitionLoading: false };
    this.historyRevision++;
    this.historyState.set({ uid, items: [historyProduct, ...this.history().filter(item => item.id !== product.id && item.id !== replaceId && !sameListing(item))].slice(0, 30) });
    this.queueHistory(async signal => {
      if (replaceId) await this.historyApi.remove(replaceId, uid, signal);
      await this.historyApi.save(historyProduct, uid, signal);
    });
  }
  private async loadHistory(uid: string, epoch: number, signal: AbortSignal) {
    const revision = this.historyRevision;
    try {
      const items = await this.historyApi.list(uid, signal);
      if (this.current(uid, epoch)) {
        const current = revision === this.historyRevision ? [] : this.history();
        const ids = new Set(current.map(item => item.id));
        const urls = new Set(current.map(item => item.selectedCandidate?.url).filter(Boolean));
        this.historyState.set({ uid, items: [...current, ...items.filter(item => !item.demo && !ids.has(item.id) && !urls.has(item.selectedCandidate?.url))].slice(0, 30) });
      }
    } catch {
      if (this.current(uid, epoch)) this.historyError.set('Could not load account history. Please retry.');
    } finally { if (this.current(uid, epoch)) this.historyLoading.set(false); }
  }
  async retryHistory() {
    const uid = this.accountUid();
    if (!uid || this.historyLoading()) return;
    this.historyError.set('');
    this.historyLoading.set(true);
    const epoch = this.epoch, signal = this.controller.signal;
    await this.historyQueue;
    if (this.current(uid, epoch)) await this.loadHistory(uid, epoch, signal);
  }
  private queueHistory(operation: (signal: AbortSignal) => Promise<void>) {
    const uid = this.accountUid(), epoch = this.epoch, signal = this.controller.signal;
    this.historyQueue = this.historyQueue.then(async () => {
      if (!uid || !this.current(uid, epoch)) return;
      try { await operation(signal); }
      catch { if (this.current(uid, epoch)) this.historyError.set('History changes could not sync. Please retry by reopening the product.'); }
    });
    return this.historyQueue;
  }
  async toggleSave(product: Product) {
    if (product.demo) return;
    if (!this.canSave()) {
      this.notice.set(
        this.syncError() || 'Wait for your saved products to finish syncing, then try again.',
      );
      return;
    }
    if (this.isSaving(product.id)) return;
    this.notice.set('');
    const uid = this.accountUid();
    if (!uid) {
      const exists = this.guestSaved().some((item) => item.id === product.id);
      if (!exists && this.guestSaved().length >= MAX_GUEST_SAVES) {
        this.notice.set(
          `This device can hold ${MAX_GUEST_SAVES} saved products. Remove one or sign in to save more.`,
        );
        return;
      }
      const saved = exists
        ? this.guestSaved().filter((item) => item.id !== product.id)
        : [product, ...this.guestSaved()];
      if (this.persist('snapcompare.saved', saved)) this.guestSaved.set(saved);
      return;
    }
    const epoch = this.epoch,
      remove = this.saved().some((item) => item.id === product.id);
    this.pending.update((ids) => new Set([...ids, product.id]));
    try {
      if (remove) {
        await this.api.remove(product.id, uid, this.controller.signal);
        if (this.current(uid, epoch))
          this.cloud.update((state) => ({
            ...state,
            items: state.items.filter((item) => item.id !== product.id),
          }));
      } else {
        const saved = await this.api.save(product, uid, this.controller.signal);
        if (this.current(uid, epoch))
          this.cloud.update((state) => ({
            ...state,
            items: [
              { ...saved, ...(product.image ? { image: product.image } : {}) },
              ...state.items.filter((item) => item.id !== saved.id),
            ],
          }));
      }
    } catch (error) {
      if (this.current(uid, epoch)) this.notice.set(savedError(error));
    } finally {
      if (this.current(uid, epoch))
        this.pending.update((ids) => new Set([...ids].filter((id) => id !== product.id)));
    }
  }
  async importGuestSaves() {
    const uid = this.accountUid(),
      snapshot = this.guestSaved();
    if (!uid || !snapshot.length || !this.canSave() || this.pending().size) return;
    const epoch = this.epoch;
    this.importing.set(true);
    this.notice.set('');
    try {
      const products = await this.api.importGuest(snapshot, uid, this.controller.signal);
      if (!this.current(uid, epoch)) return;
    this.cloud.set({ uid, items: products.filter((product) => !product.demo), ready: true });
      const imported = new Set(snapshot.map((product) => product.id));
      const remaining = this.guestSaved().filter((product) => !imported.has(product.id));
      this.guestSaved.set(remaining);
      if (this.persist('snapcompare.saved', remaining))
        this.notice.set('Your device saves have been imported into this account.');
    } catch (error) {
      if (this.current(uid, epoch)) this.notice.set(savedError(error));
    } finally {
      if (this.current(uid, epoch)) this.importing.set(false);
    }
  }
  clearHistory() {
    const uid = this.accountUid();
    if (!uid) return;
    this.historyRevision++;
    return this.queueHistory(async signal => {
      await this.historyApi.clear(uid, signal);
      if (this.accountUid() === uid && !signal.aborted) this.historyState.set({ uid, items: [] });
    });
  }
  removeFromHistory(id: string) {
    const uid = this.accountUid();
    if (!uid) return;
    this.historyRevision++;
    return this.queueHistory(async signal => {
      await this.historyApi.remove(id, uid, signal);
      if (this.accountUid() === uid && !signal.aborted)
        this.historyState.update(state => ({ ...state, items: state.items.filter(item => item.id !== id) }));
    });
  }
  artFor(category: string) {
    return category === 'Laptops'
      ? 'laptop'
      : category === 'Headphones'
        ? 'headphones'
        : category === 'Home Appliances'
          ? 'appliance'
          : category === 'Mobiles'
            ? 'phone'
            : 'bag';
  }
  private restore(key: string): Product[] {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value)
        ? value
            .filter(
              (product): product is Product =>
                product &&
                product.demo !== true &&
                typeof product.id === 'string' &&
                typeof product.name === 'string' &&
                CATEGORIES.includes(product.category) &&
                Array.isArray(product.offers) &&
                Array.isArray(product.history) &&
                Array.isArray(product.specs) &&
                Array.isArray(product.pros),
            )
            .slice(0, MAX_GUEST_SAVES)
            .map((product) => {
              const selectedCandidate = savedListingReference(product.selectedCandidate);
              return { ...product, selectedCandidate, imageSearch: !!selectedCandidate };
            })
        : [];
    } catch {
      return [];
    }
  }
  private persist(key: string, products: Product[]) {
    try {
      localStorage.setItem(key, JSON.stringify(products.map(({ image, selectedCandidate, ...product }) => ({
        ...product, ...(savedListingReference(selectedCandidate) ? { selectedCandidate: savedListingReference(selectedCandidate) } : {}),
      }))));
      return true;
    } catch {
      this.notice.set(
        'Your browser could not update its local storage. Device changes may not survive a reload.',
      );
      return false;
    }
  }
}
