import { Product } from './product';
import { productDestination } from './retailer-url';
import type { VisualCandidate } from './visual-candidate';

// Deliberately excludes screenshots, retailer prices, price history and AI claims.
export type SavedProductInput = Pick<
  Product,
  'id' | 'name' | 'brand' | 'model' | 'variant' | 'category' | 'specs' | 'demo'
> & { selectedCandidate?: Pick<VisualCandidate, 'title' | 'retailer' | 'url'> };
export const MAX_ACCOUNT_SAVES = 100;
export const MAX_GUEST_SAVES = 30;

export function savedListingReference(candidate?: VisualCandidate): SavedProductInput['selectedCandidate'] {
  if (!candidate || typeof candidate.title !== 'string' || !candidate.title.trim() || typeof candidate.retailer !== 'string' || !candidate.retailer.trim()) return;
  const url = productDestination(candidate.url);
  if (!url) return;
  return { title: candidate.title.slice(0, 300), retailer: candidate.retailer.slice(0, 100), url };
}

export function savedProductInput(product: Product): SavedProductInput {
  return {
    id: product.id,
    name: product.name,
    brand: product.brand,
    model: product.model,
    variant: product.variant,
    category: product.category,
    specs: product.specs.map(({ label, value }) => ({ label, value })),
    demo: product.demo,
    ...(!product.demo && savedListingReference(product.selectedCandidate) ? { selectedCandidate: savedListingReference(product.selectedCandidate) } : {}),
  };
}
