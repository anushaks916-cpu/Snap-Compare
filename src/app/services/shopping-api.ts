import { Injectable } from '@angular/core';
import { Product } from '../models/product';
import { ShoppingResult, PriceObservation } from '../models/shopping';
import { productDestination } from '../models/retailer-url';

@Injectable({ providedIn: 'root' })
export class ShoppingApi {
  async googleHistory(product: Product, signal: AbortSignal): Promise<{ observations: PriceObservation[]; message: string }> {
    const response = await fetch('/api/products/imported-history', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...this.metadata(product), ...(product.selectedCandidate ? { listingUrl: product.selectedCandidate.url, selectedTitle: product.selectedCandidate.title } : {}) }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(body?.observations) || typeof body.message !== 'string')
      throw new Error(body?.error?.message || 'Google history is unavailable. Recorded history is still available.');
    return body;
  }
  async resolveProduct(token: string, signal: AbortSignal): Promise<string> {
    const response = await fetch(`/api/products/retailer-link/${encodeURIComponent(token)}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
    });
    const body = await response.json().catch(() => null);
    const url = productDestination(body?.url);
    if (!response.ok || !url)
      throw new Error(
        body?.error?.message ||
          'The exact product page is unavailable. Refresh prices or choose another listing.',
      );
    return url;
  }
  similar(product: Product, signal: AbortSignal): Promise<ShoppingResult> {
    return this.search(product, signal, true);
  }
  private metadata(product: Product) {
    return {
      name: product.name,
      brand: product.brand,
      model: product.model,
      variant: product.variant,
      category: product.category,
      specs: product.specs,
    };
  }
  async history(product: Product, signal: AbortSignal): Promise<PriceObservation[]> {
    try {
      const response = await fetch('/api/products/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...this.metadata(product), ...(product.selectedCandidate ? { listingUrl: product.selectedCandidate.url, selectedTitle: product.selectedCandidate.title } : {}) }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(body?.observations)) throw new Error();
      return body.observations;
    } catch {
      throw new Error(
        'Recorded prices are temporarily unavailable. You can still search current listings.',
      );
    }
  }
  async search(product: Product, signal: AbortSignal, similar = false): Promise<ShoppingResult> {
    let response: Response;
    try {
      response = await fetch('/api/products/offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(similar ? { similar: true } : {}),
          ...(!similar && product.selectedCandidate ? { selectedTitle: product.selectedCandidate.title } : {}),
          name: product.name,
          brand: product.brand,
          model: product.model,
          variant: product.variant,
          category: product.category,
          specs: product.specs,
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
      });
    } catch {
      throw new Error(
        'Price search could not connect. Check that the backend is running and try again.',
      );
    }
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(
        body?.error?.message || 'Prices are temporarily unavailable. Please try again.',
      );
    if (
      !body ||
      !Array.isArray(body.offers) ||
      body.currency !== 'INR' ||
      typeof body.checkedAt !== 'string'
    )
      throw new Error('Price search returned incomplete results. Please try again.');
    return body as ShoppingResult;
  }
}
