import { Injectable } from '@angular/core';
import { SavedProductsApi } from './saved-products-api';
import { savedProductInput } from '../models/saved-product';
import { Product } from '../models/product';

export async function historyPreview(source?: string): Promise<string | undefined> {
  if (!source?.startsWith('data:image/')) return undefined;
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 480 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Preview unavailable');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const preview = canvas.toDataURL('image/jpeg', 0.75);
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
