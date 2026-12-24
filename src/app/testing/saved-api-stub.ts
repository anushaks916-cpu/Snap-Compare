import { vi } from 'vitest';
import { Product } from '../models/product';

export function createSavedApiStub() {
  const accounts = new Map<string, Product[]>();
  return {
    accounts,
    list: vi.fn(async (uid: string, _signal: AbortSignal) => [...(accounts.get(uid) || [])]),
    save: vi.fn(async (product: Product, uid: string, _signal: AbortSignal) => {
      const { image, ...saved } = product;
      accounts.set(uid, [
        saved,
        ...(accounts.get(uid) || []).filter((item) => item.id !== saved.id),
      ]);
      return saved;
    }),
    remove: vi.fn(async (id: string, uid: string, _signal: AbortSignal) => {
      accounts.set(
        uid,
        (accounts.get(uid) || []).filter((item) => item.id !== id),
      );
    }),
    importGuest: vi.fn(async (products: Product[], uid: string, _signal: AbortSignal) => {
      const existing = accounts.get(uid) || [];
      const ids = new Set(existing.map((product) => product.id));
      const all = [
        ...existing,
        ...products
          .filter((product) => !ids.has(product.id))
          .map(({ image, ...product }) => product),
      ];
      accounts.set(uid, all);
      return all;
    }),
  };
}
