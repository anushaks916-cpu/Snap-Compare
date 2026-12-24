import { vi } from 'vitest';
import { Product } from '../models/product';
export function createHistoryApiStub() {
  const accounts = new Map<string, Product[]>();
  return {
    accounts,
    list: vi.fn(async (uid: string, _signal: AbortSignal) => [...(accounts.get(uid) || [])]),
    save: vi.fn(async (product: Product, uid: string, _signal: AbortSignal) => {
      accounts.set(uid, [product, ...(accounts.get(uid) || []).filter(item => item.id !== product.id)]);
      return product;
    }),
    remove: vi.fn(async (id: string, uid: string, _signal: AbortSignal) => {
      accounts.set(uid, (accounts.get(uid) || []).filter(item => item.id !== id));
    }),
    clear: vi.fn(async (uid: string, _signal: AbortSignal) => { accounts.delete(uid); }),
  };
}
