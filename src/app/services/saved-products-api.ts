import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth';
import { Product } from '../models/product';
import { savedProductInput } from '../models/saved-product';

export class SavedApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export function savedError(error: unknown): string {
  return error instanceof SavedApiError
    ? error.message
    : 'Account saves are temporarily unavailable. Please try again. Your device saves are unchanged.';
}
@Injectable({ providedIn: 'root' })
export class SavedProductsApi {
  private readonly auth = inject(AuthService);
  protected readonly basePath: string = '/api/saved-products';
  protected async request<T>(
    path: string,
    uid: string,
    signal: AbortSignal,
    method = 'GET',
    body?: unknown,
  ): Promise<T> {
    if (this.auth.user()?.uid !== uid) throw new DOMException('Account changed', 'AbortError');
    const token = await this.auth.getIdToken();
    if (signal.aborted || this.auth.user()?.uid !== uid)
      throw new DOMException('Account changed', 'AbortError');
    if (!token) throw new SavedApiError('UNAUTHORIZED', 'Sign in again to sync saved products.');
    const response = await fetch(`${this.basePath}${path}`, {
      method,
      signal,
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 204) return undefined as T;
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof result?.error?.code === 'string' ? result.error.code : 'UNAVAILABLE';
      const message =
        response.status === 401
          ? 'Your sign-in session expired. Sign in again to sync your saved products.'
          : response.status === 409
            ? 'Your account has reached its saved-product limit. Remove products before adding or importing more.'
            : response.status === 413
              ? 'This import is too large. Remove some device saves and try again.'
              : response.status === 429
                ? 'Too many sync requests. Please wait a minute and try again.'
                : response.status === 400
                  ? 'Some product details could not be saved. Check the product and try again.'
                  : 'Account saves are temporarily unavailable. Please try again. Your device saves are unchanged.';
      throw new SavedApiError(code, message);
    }
    if (!result || typeof result !== 'object')
      throw new SavedApiError(
        'INVALID_RESPONSE',
        'The saved-products service returned an unexpected response. Please try again.',
      );
    return result as T;
  }
  async list(uid: string, signal: AbortSignal): Promise<Product[]> {
    const result = await this.request<{ products: Product[] }>('', uid, signal);
    if (!Array.isArray(result.products))
      throw new SavedApiError(
        'INVALID_RESPONSE',
        'Unable to load saved products. Please try again.',
      );
    return result.products;
  }
  async save(product: Product, uid: string, signal: AbortSignal) {
    return (
      await this.request<{ product: Product }>(
        `/${encodeURIComponent(product.id)}`,
        uid,
        signal,
        'PUT',
        savedProductInput(product),
      )
    ).product;
  }
  async remove(id: string, uid: string, signal: AbortSignal) {
    await this.request<void>(`/${encodeURIComponent(id)}`, uid, signal, 'DELETE');
  }
  async importGuest(products: Product[], uid: string, signal: AbortSignal) {
    const result = await this.request<{ products: Product[] }>('/import', uid, signal, 'POST', {
      products: products.map(savedProductInput),
    });
    if (!Array.isArray(result.products))
      throw new SavedApiError(
        'INVALID_RESPONSE',
        'Unable to import saved products. Your device saves are unchanged.',
      );
    return result.products;
  }
}
