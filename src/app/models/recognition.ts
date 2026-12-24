import { Category, Product } from './product';

export interface Recognition {
  status: 'identified' | 'partial' | 'unidentified';
  name: string;
  brand: string;
  model: string;
  variant: string;
  category: Category;
  specs: Product['specs'];
}
