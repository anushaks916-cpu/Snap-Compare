import { Injectable } from '@angular/core';
import { SavedProductsApi } from './saved-products-api';
import { savedProductInput } from '../models/saved-product';
import { Product } from '../models/product';
import { photoCanvas } from './photo';

export async function historyPreview(source?: string): Promise<string | undefined> {
  if (!source?.startsWith('data:image/')) return undefined;
  const preview = (await photoCanvas(source, 480)).toDataURL('image/jpeg', 0.75);
  if (preview.length > 280000) throw new Error('Preview too large');
  return preview;
}

@Injectable({ providedIn: 'root' })
export class HistoryApi extends SavedProductsApi {
  protected override readonly basePath = '/api/history';
  override async save(product: Product, uid: string, signal: AbortSignal) {
    const image = await historyPreview(product.image);
    return (await this.request<{ product: Product }>(`/${encodeURIComponent(product.id)}`, uid, signal, 'PUT', {
      ...savedProductInput(product), ...(image ? { image } : {}),
    })).product;
  }
  async clear(uid: string, signal: AbortSignal) { await this.request('', uid, signal, 'DELETE'); }
}
