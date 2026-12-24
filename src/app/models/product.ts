import type { VisualCandidate } from './visual-candidate';
export type Category =
  | 'Mobiles'
  | 'Laptops'
  | 'Headphones'
  | 'Home Appliances'
  | 'Shoes'
  | 'Fashion & Accessories'
  | 'Other';
export interface Offer {
  origin?: 'image';
  retailer: string;
  price: number;
  delivery: string;
  title?: string;
  url?: string;
  linkType?: 'retailer' | 'shopping';
  match?: 'model' | 'possible' | 'alternative';
  comparable?: boolean;
  condition?: 'New' | 'Refurbished' | 'Used' | 'Open box' | 'Not specified';
  configuration?: string[];
  matchReason?: string;
  checkedAt?: string;
  thumbnail?: string;
  retailerToken?: string;
  listingId?: string;
  storeUrl?: string;
  officialBrand?: boolean;
}
export interface PricePoint {
  day: string;
  amazon: number;
  flipkart: number;
  reliance: number;
}
export interface Product {
  imageKey?: string;
  selectedCandidate?: VisualCandidate;
  imageSearch?: boolean;
  photoDetailsPending?: boolean;
  recognitionLoading?: boolean;
  recognitionMessage?: string;
  id: string;
  name: string;
  brand: string;
  model: string;
  variant: string;
  category: Category;
  image?: string;
  art: string;
  specs: { label: string; value: string }[];
  demo: boolean;
  offers: Offer[];
  history: PricePoint[];
  analysis?: string;
  pros: string[];
  caution?: string;
}
export interface DraftProduct {
  name: string;
  brand: string;
  model: string;
  variant: string;
  category: Category;
  image?: string;
  specs?: Product['specs'];
  recognition?: 'identified' | 'partial' | 'unidentified' | 'unavailable';
  recognitionMessage?: string;
}
export const CATEGORIES: Category[] = [
  'Mobiles',
  'Laptops',
  'Headphones',
  'Home Appliances',
  'Shoes',
  'Fashion & Accessories',
  'Other',
];
