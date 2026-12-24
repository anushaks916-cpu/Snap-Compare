import { Product } from '../models/product';
// Illustrative examples only; never used as recognition results or live prices.
export const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'example-galaxy',
    name: 'Samsung Galaxy S24',
    brand: 'Samsung',
    model: 'Galaxy S24',
    variant: '128GB · Onyx Black',
    category: 'Mobiles',
    art: 'phone',
    demo: true,
    specs: [
      { label: 'Display', value: '6.2″ AMOLED' },
      { label: 'Storage', value: '128GB' },
      { label: 'Camera', value: '50MP' },
      { label: 'Battery', value: '4,000 mAh' },
    ],
    offers: [
      { retailer: 'Amazon', price: 54999, delivery: 'Free delivery' },
      { retailer: 'Flipkart', price: 55999, delivery: 'Free delivery' },
      { retailer: 'Reliance Digital', price: 57499, delivery: 'Delivery varies' },
    ],
    history: [
      { day: '1 Jan', amazon: 58999, flipkart: 59499, reliance: 60999 },
      { day: '5 Jan', amazon: 57499, flipkart: 57999, reliance: 59499 },
      { day: '10 Jan', amazon: 56499, flipkart: 56999, reliance: 58999 },
      { day: '15 Jan', amazon: 54999, flipkart: 55499, reliance: 57499 },
      { day: '20 Jan', amazon: 52999, flipkart: 54499, reliance: 57499 },
      { day: '25 Jan', amazon: 55999, flipkart: 56299, reliance: 58249 },
      { day: '30 Jan', amazon: 54999, flipkart: 55999, reliance: 57499 },
    ],
    analysis:
      'In this example, Amazon has the lowest offer at ₹54,999. That is ₹2,000 above the example historical low. If your purchase is not urgent, a little patience could pay off. Check the exact variant, warranty and final checkout price before buying.',
    pros: ['Premium display', 'Compact design'],
    caution: 'Modest charging speed',
  },
  {
    id: 'example-sony',
    name: 'Sony WH-1000XM5',
    brand: 'Sony',
    model: 'WH-1000XM5',
    variant: 'Wireless · Black',
    category: 'Headphones',
    art: 'headphones',
    demo: true,
    specs: [
      { label: 'Type', value: 'Over-ear' },
      { label: 'Connection', value: 'Bluetooth' },
      { label: 'Noise control', value: 'Active ANC' },
      { label: 'Battery', value: 'Up to 30 hours' },
    ],
    offers: [
      { retailer: 'Amazon', price: 26990, delivery: 'Free delivery' },
      { retailer: 'Flipkart', price: 27990, delivery: 'Free delivery' },
    ],
    history: [],
    analysis:
      'This example compares two offers for the same headphone model. Confirm the seller warranty and return policy, especially when comparing imported and domestic units.',
    pros: ['Noise cancellation', 'Long battery life'],
    caution: 'Check warranty coverage',
  },
];
