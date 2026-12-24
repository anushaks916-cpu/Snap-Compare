import { Category, Offer, Product } from './product';

export interface ShoppingQuery {
  similar?: boolean;
  selectedTitle?: string;
  listingUrl?: string;
  name: string;
  brand: string;
  model: string;
  variant: string;
  category: Category;
  specs: Product['specs'];
}
export interface ShoppingResult {
  offers: Offer[];
  checkedAt: string;
  currency: 'INR';
  observations?: PriceObservation[];
  historyError?: string;
}
export interface PriceObservation {
  source?: 'current';
  retailer: string;
  title: string;
  price: number;
  observedAt: string;
  listingId: string;
}
