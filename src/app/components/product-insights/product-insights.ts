import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { ShoppingApi } from '../../services/shopping-api';
import { ShoppingResult, PriceObservation } from '../../models/shopping';
import { ObservedHistory } from '../observed-history/observed-history';
import { VisualMatches } from '../visual-matches/visual-matches';
import { Offer, DraftProduct, CATEGORIES } from '../../models/product';
import { FormsModule } from '@angular/forms';
import type { VisualCandidate } from '../../models/visual-candidate';
import { relatedImageListing } from '../../models/image-product-match';
import { productDestination } from '../../models/retailer-url';
import { ProductStore } from '../../services/product-store';
import { Icon } from '../icon/icon';
import { Modal } from '../modal/modal';
import { ProductArt } from '../product-art/product-art';
@Component({
  styleUrls: [
    './product-insights.scss',
    './product-insights.sections.scss',
    './product-insights.responsive.scss',
    './product-insights.shopping.scss',
    './product-insights.similar.scss',
    './product-insights.photo.scss',
  ],
  selector: 'app-product-insights',
  imports: [CurrencyPipe, DatePipe, Icon, Modal, ProductArt, ObservedHistory, VisualMatches, FormsModule],
  templateUrl: './product-insights.html',
})
export class ProductInsights {
  readonly store = inject(ProductStore);
  readonly categories = CATEGORIES;
  readonly photoForm = signal<DraftProduct | null>(null);
  readonly photoError = signal('');
  readonly photoCandidates = signal<VisualCandidate[]>([]);
  readonly googleObservations = signal<PriceObservation[]>([]);
  readonly googleHistoryMessage = signal('');
  readonly googleHistoryLoading = signal(false);
  private googleHistoryController?: AbortController;
  async loadGoogleHistory() {
    const product = this.store.selected();
    if (!product || this.googleHistoryLoading()) return;
    const controller = new AbortController();
    this.googleHistoryController?.abort();
    this.googleHistoryController = controller;
    this.googleHistoryLoading.set(true);
    this.googleHistoryMessage.set('');
    try {
      const reference = this.imageReference();
      const result = await this.shopping.googleHistory({ ...product, ...(reference ? { selectedCandidate: reference } : {}) }, controller.signal);
      if (!controller.signal.aborted) { this.googleObservations.set(result.observations); this.googleHistoryMessage.set(result.message); }
    } catch (error) {
      if (!controller.signal.aborted) this.googleHistoryMessage.set(error instanceof Error ? error.message : 'Google history is unavailable.');
    } finally { if (!controller.signal.aborted) this.googleHistoryLoading.set(false); }
  }
  selectCandidate(candidate: VisualCandidate) {
    const reselected = this.store.selected()?.selectedCandidate?.url === candidate.url;
    this.store.selectPhotoCandidate(candidate);
    if (reselected) this.retryPrices();
  }
  editSelectedDetails() {
    const product = this.store.selected();
    if (product) this.store.selected.set({ ...product, photoDetailsPending: true });
  }
  confirmPhoto() {
    const draft = this.photoForm();
    if (!draft?.name.trim()) {
      this.photoError.set('Add a product name before comparing prices.');
      return;
    }
    this.store.confirmPhoto(draft);
  }
  readonly message = signal('');
  readonly failedImages = signal<ReadonlySet<string>>(new Set());
  imageFailed(image: string) {
    this.failedImages.update((values) => new Set([...values, image]));
  }
  readonly linkPending = signal<ReadonlySet<string>>(new Set());
  readonly linkErrors = signal<Record<string, string>>({});
  private readonly activeLinks = new Map<
    string,
    { controller: AbortController; tab: Window | null }
  >();
  linkId(offer: Offer) {
    return offer.listingId || offer.retailerToken || offer.url || offer.retailer + offer.title;
  }
  retailerHref(offer: Offer) {
    const direct = offer.linkType === 'retailer' ? productDestination(offer.url) : null;
    return (
      direct ||
      (offer.retailerToken
        ? '/api/products/visit/' + encodeURIComponent(offer.retailerToken)
        : null)
    );
  }
  async visitProduct(offer: Offer, event: Event) {
    if (offer.linkType === 'retailer' && productDestination(offer.url)) return;
    event.preventDefault();
    const id = this.linkId(offer);
    if (!offer.retailerToken || this.linkPending().has(id)) return;
    this.linkErrors.update((errors) => ({ ...errors, [id]: '' }));
    this.linkPending.update((values) => new Set([...values, id]));
    const controller = new AbortController();
    const tab = window.open('about:blank', '_blank');
    if (tab) {
      tab.opener = null;
      tab.document.title = 'Opening product page';
      tab.document.body.textContent = 'Finding the exact product page...';
    }
    this.activeLinks.set(id, { controller, tab });
    try {
      const url = await this.shopping.resolveProduct(offer.retailerToken, controller.signal);
      if (controller.signal.aborted) return;
      if (tab) {
        if (!tab.closed) tab.location.replace(url);
      } else window.location.assign(url);
    } catch (error) {
      if (tab && !tab.closed) tab.close();
      if (!controller.signal.aborted)
        this.linkErrors.update((errors) => ({
          ...errors,
          [id]:
            error instanceof Error
              ? error.message
              : 'Exact product link unavailable. Refresh prices and try again.',
        }));
    } finally {
      this.activeLinks.delete(id);
      this.linkPending.update((values) => {
        const next = new Set(values);
        next.delete(id);
        return next;
      });
    }
  }
  private readonly shopping = inject(ShoppingApi);
  private readonly refresh = signal(0);
  readonly pricesLoading = signal(false);
  readonly pricesError = signal('');
  readonly prices = signal<ShoppingResult | null>(null);
  readonly observations = signal<PriceObservation[]>([]);
  readonly historyError = signal('');
  readonly historyLoading = signal(false);
  readonly similarProducts = signal<ShoppingResult | null>(null);
  readonly similarLoading = signal(false);
  readonly similarError = signal('');
  private readonly similarRefresh = signal(0);
  private readonly similarSection = viewChild<ElementRef<HTMLElement>>('similarSection');
  private readonly similarFor = signal<string | null>(null);
  /** Similar products cost a separate paid search, so wait until the shopper reaches them. */
  readonly similarRequested = computed(() => !!this.store.selected() && this.similarFor() === this.store.selected()?.id);
  showSimilar() {
    this.similarFor.set(this.store.selected()?.id || null);
  }
  readonly similarOffers = computed(() => this.similarProducts()?.offers || []);
  readonly canFindSimilar = computed(
    () => !!this.store.selected() && this.store.selected()?.category !== 'Other',
  );
  readonly imageReference = computed(() => this.store.selected()?.selectedCandidate || this.photoCandidates()[0]);
  readonly matchingImageListings = computed(() => {
    const product = this.store.selected(), reference = this.imageReference();
    if (!product || !reference) return [];
    const currentReference = this.photoCandidates().find((row) => row.url === reference.url && row.title === reference.title) || reference;
    const candidates = [currentReference, ...this.photoCandidates().filter((row) => row.url !== reference.url)];
    return candidates.filter((row) => relatedImageListing({ ...product, selectedCandidate: reference }, row));
  });
  readonly unpricedListings = computed(() => {
    const pricedUrls = new Set(this.offers().map((offer) => offer.url));
    return this.matchingImageListings().filter((row) => !row.price && !pricedUrls.has(row.url));
  });
  readonly retailerSites = computed(() => {
    const urls = [...this.matchingImageListings().map((row) => row.url), ...this.offers().map((row) => row.url)].filter((url): url is string => !!url);
    return new Set(urls.map((url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } })).size;
  });
  readonly offers = computed(() => {
    const product = this.store.selected();
    if (product?.demo) return product.offers;
    const shopping = this.prices()?.offers || [];
    const reference = this.imageReference();
    if (!product || !reference) return shopping;
    const urls = new Set(shopping.map((offer) => offer.url));
    const images: Offer[] = this.matchingImageListings().filter((row) => row.price?.currency === 'INR' && Number.isFinite(row.price.amount) && row.price.amount > 0 && !urls.has(row.url))
      .map((row) => ({
        origin: 'image', title: row.title, retailer: row.retailer, price: row.price!.amount,
        url: row.url, linkType: 'retailer', thumbnail: row.thumbnail, checkedAt: row.price!.checkedAt,
        match: 'possible', comparable: false, condition: 'Not specified',
        delivery: 'Check retailer site', listingId: row.url,
        matchReason: row.url === product.selectedCandidate?.url
          ? 'Price from your selected listing. Confirm the final variant and price on the retailer site.'
          : 'Distinctive product name matches your selection. Exact article, size and variant are not confirmed.',
      }));
    return [...shopping, ...images].sort((a, b) => a.price - b.price);
  });
  /** The most trustworthy listings available: confirmed, then same model, then anything similar in name. */
  readonly bestPrice = computed(() => {
    const confirmed = this.comparableOffers();
    if (confirmed.length) return { level: 'confirmed' as const, offers: confirmed, skipped: 0 };
    const listed = this.offers().filter((offer) => offer.match !== 'alternative' && Number.isFinite(offer.price) && offer.price > 0);
    const sameModel = listed.filter((offer) => offer.match === 'model' && !offer.officialBrand);
    const candidates = sameModel.length ? sameModel : listed;
    // Far below the usual price is more likely an accessory, a fake or a mistake than a bargain.
    const prices = candidates.map((offer) => offer.price).sort((a, b) => a - b);
    const usual = prices[Math.floor(prices.length / 2)];
    const offers = prices.length < 3 ? candidates : candidates.filter((offer) => offer.price >= usual / 2);
    return { level: sameModel.length ? ('model' as const) : ('listed' as const), offers, skipped: candidates.length - offers.length };
  });
  readonly best = computed(() => {
    const offers = this.bestPrice().offers;
    return offers.length ? Math.min(...offers.map((offer) => offer.price)) : null;
  });
  readonly lowest = computed(() => {
    if (!this.store.selected()?.demo)
      return this.observations().length
        ? Math.min(...this.observations().map((row) => row.price))
        : null;
    const points = this.store.selected()?.history || [];
    return points.length
      ? Math.min(...points.flatMap((p) => [p.amazon, p.flipkart, p.reliance]))
      : null;
  });
  readonly savings = computed(() => {
    const offers = this.comparableOffers();
    return offers.length > 1 ? Math.max(...offers.map((o) => o.price)) - this.best()! : null;
  });
  readonly comparableOffers = computed(() =>
    this.store.selected()?.demo
      ? this.offers()
      : this.offers().filter(
          (offer) => !offer.officialBrand && offer.match === 'model' && offer.comparable === true,
        ),
  );
  readonly offerGroups = computed(() => {
    const offers = this.offers();
    if (this.store.selected()?.demo)
      return [{ label: 'Example offers', note: 'Illustrative prices only.', offers }];
    return [
      {
        label: 'Selected product — retailer price candidates',
        note: 'Your selected listing and other retailer image results with the same distinctive product name. Exact article and variant remain unverified; these prices do not contribute to savings or history.',
        offers: offers.filter((o) => o.origin === 'image'),
      },
      {
        label: 'Original-brand listings',
        note: 'Prices from the recognised brand. The exact article in your image is not confirmed.',
        offers: offers.filter((o) => o.officialBrand),
      },
      {
        label: 'Model-matched titles',
        note: 'Only listings with confirmed requested details and condition contribute to the price summary.',
        offers: offers.filter((o) => o.match === 'model' && !o.officialBrand),
      },
      {
        label: 'Unverified listings',
        note: 'The full model or configuration is not confirmed. Check the seller page; these prices do not affect savings or history.',
        offers: offers.filter((o) => o.match !== 'model' && !o.officialBrand && o.origin !== 'image'),
      },
    ].filter((group) => group.offers.length);
  });
  isBest(offer: Offer) {
    return offer.price === this.best() && this.bestPrice().offers.includes(offer);
  }
  constructor() {
    effect((cleanup) => {
      this.store.selected();
      this.googleObservations.set([]);
      this.googleHistoryMessage.set('');
      this.googleHistoryLoading.set(false);
      cleanup(() => this.googleHistoryController?.abort());
    });
    effect(() => {
      const product = this.store.selected();
      this.photoError.set('');
      this.photoForm.set(product?.photoDetailsPending ? {
        name: product.recognitionLoading ? '' : product.name, brand: product.brand,
        model: product.model, variant: product.variant, category: product.category,
        image: product.image, specs: product.specs.map((spec) => ({ ...spec })),
      } : null);
    });
    effect((cleanup) => {
      this.store.selected();
      cleanup(() => {
        for (const { controller, tab } of this.activeLinks.values()) {
          controller.abort();
          if (tab && !tab.closed) tab.close();
        }
        this.activeLinks.clear();
        this.linkPending.set(new Set());
        this.linkErrors.set({});
      });
    });
    effect((cleanup) => {
      const product = this.store.selected();
      this.refresh();
      this.prices.set(null);
      if (!product?.imageSearch) {
        this.observations.set([]);
        this.historyError.set('');
        this.historyLoading.set(!!product && !product.demo && !product.photoDetailsPending);
      }
      this.pricesError.set('');
      this.pricesLoading.set(!!product && !product.demo && !product.photoDetailsPending);
      if (!product || product.demo || product.photoDetailsPending) return;
      const controller = new AbortController();
      cleanup(() => controller.abort());
      let historyFromSearch = false;
      const historyRequest = !product.imageSearch ? this.shopping.history?.(product, controller.signal) : undefined;
      if (historyRequest)
        void historyRequest
          .then((rows) => {
            if (!controller.signal.aborted && !historyFromSearch) this.observations.set(rows);
          })
          .catch((error: unknown) => {
            if (!controller.signal.aborted && !historyFromSearch)
              this.historyError.set(
                error instanceof Error ? error.message : 'Recorded prices are unavailable.',
              );
          })
          .finally(() => {
            if (!controller.signal.aborted) this.historyLoading.set(false);
          });
      else if (!product.imageSearch) this.historyLoading.set(false);
      void this.shopping
        .search(product, controller.signal, false)
        .then((result) => {
          if (!controller.signal.aborted) {
            this.prices.set(result);
            if (result.observations && !product.imageSearch) {
              historyFromSearch = true;
              this.observations.set(result.observations);
              this.historyError.set('');
              this.historyLoading.set(false);
            }
            if (result.historyError && !product.imageSearch) this.historyError.set(result.historyError);
            this.pricesLoading.set(false);
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            this.pricesError.set(
              error instanceof Error ? error.message : 'Price search failed. Please try again.',
            );
            this.pricesLoading.set(false);
          }
        });
    });
    effect((cleanup) => {
      const product = this.store.selected(), reference = this.imageReference();
      const related = this.matchingImageListings();
      this.refresh();
      if (!product?.imageSearch) return;
      const listings = reference ? [reference, ...related.filter((row) => row.url !== reference.url)].slice(0, 8) : [];
      const current: PriceObservation[] = listings.filter((listing) => listing.price?.currency === 'INR' && Number.isFinite(listing.price.amount) && listing.price.amount > 0 && Number.isFinite(Date.parse(listing.price.checkedAt)))
        .map((listing) => ({ retailer: listing.retailer, title: listing.title, price: listing.price!.amount,
          observedAt: listing.price!.checkedAt, listingId: `current:${listing.url}`, source: 'current' }));
      this.observations.set(current);
      this.historyError.set('');
      this.historyLoading.set(!!reference);
      if (!reference || !this.shopping.history) { this.historyLoading.set(false); return; }
      const controller = new AbortController();
      cleanup(() => controller.abort());
      // Each retailer remains a separate series; do not substitute another variant's history.
      void Promise.allSettled(listings.map((listing) => this.shopping.history({ ...product, selectedCandidate: listing }, controller.signal)))
        .then((results) => {
          if (controller.signal.aborted) return;
          const unique = new Map<string, PriceObservation>();
          for (const result of results) if (result.status === 'fulfilled')
            for (const row of result.value) unique.set(`${row.listingId}|${row.observedAt}`, row);
          for (const row of current) {
            const previous = [...unique.values()].find((saved) => saved.retailer === row.retailer && saved.title === row.title);
            const id = previous?.listingId || row.listingId;
            const key = `${id}|${row.observedAt}`;
            if (!unique.has(key)) unique.set(key, { ...row, listingId: id });
          }
          this.observations.set([...unique.values()].sort((a, b) => a.observedAt.localeCompare(b.observedAt)));
          if (results.some((result) => result.status === 'rejected')) this.historyError.set('Some retailer histories could not load. Available recorded observations are shown.');
        })
        .finally(() => { if (!controller.signal.aborted) this.historyLoading.set(false); });
    });
    effect((cleanup) => {
      const section = this.similarSection()?.nativeElement;
      // While prices load the page is short, so this section would be in view too early.
      if (!section || this.pricesLoading() || this.similarRequested()) return;
      if (typeof IntersectionObserver === 'undefined') {
        this.showSimilar();
        return;
      }
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) this.showSimilar();
      });
      observer.observe(section);
      cleanup(() => observer.disconnect());
    });
    effect((cleanup) => {
      const product = this.store.selected();
      const requested = this.similarRequested();
      this.similarRefresh();
      this.similarProducts.set(null);
      this.similarError.set('');
      this.similarLoading.set(!!product && !product.demo && !product.photoDetailsPending && product.category !== 'Other');
      if (!product || product.demo || product.photoDetailsPending || product.category === 'Other' || !requested) return;
      const controller = new AbortController();
      cleanup(() => controller.abort());
      const request = this.shopping.similar?.(product, controller.signal);
      if (!request) {
        this.similarLoading.set(false);
        return;
      }
      void request
        .then((result) => {
          if (!controller.signal.aborted) {
            this.similarProducts.set({
              ...result,
              offers: result.offers.map((offer) => ({
                ...offer,
                match: 'alternative' as const,
                comparable: false,
              })),
            });
            this.similarLoading.set(false);
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            this.similarError.set(
              error instanceof Error ? error.message : 'Similar products are unavailable.',
            );
            this.similarLoading.set(false);
          }
        });
    });
    effect(() => {
      this.store.selected();
      this.message.set('');
    });
  }
  retryPrices() {
    this.refresh.update((value) => value + 1);
  }
  retrySimilar() {
    this.similarRefresh.update((value) => value + 1);
  }
  scrollSimilar(track: HTMLElement, direction: number) {
    track.scrollBy({
      left: direction * Math.max(track.clientWidth * 0.8, 220),
      behavior: 'smooth',
    });
  }
  demoDeal() {
    this.message.set(
      'These offers are illustrative. Live retailer links will appear when shopping services are connected.',
    );
  }
}
