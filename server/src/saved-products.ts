import { z } from 'zod';
import { CATEGORIES, Product } from '../../src/app/models/product.js';
import { MAX_GUEST_SAVES, SavedProductInput } from '../../src/app/models/saved-product.js';
import { SAMPLE_PRODUCTS } from '../../src/app/data/sample-products.js';
import { ApiError } from './errors.js';
import { retailProductCandidate } from './product-pages.js';

export const productIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const savedProductSchema = z
  .object({
    id: productIdSchema,
    name: z.string().trim().min(1).max(160),
    brand: z.string().trim().max(80),
    model: z.string().trim().max(100),
    variant: z.string().trim().max(160),
    category: z.enum(CATEGORIES as [(typeof CATEGORIES)[number], ...(typeof CATEGORIES)[number][]]),
    specs: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(60),
            value: z.string().trim().min(1).max(160),
          })
          .strict(),
      )
      .max(12),
    demo: z.boolean(),
    selectedCandidate: z.object({
      title: z.string().trim().min(1).max(300),
      retailer: z.string().trim().min(1).max(100),
      url: z.string().max(4096),
    }).strict().refine((listing) => !!retailProductCandidate(listing.url, listing.title), 'Use a retailer product listing.').optional(),
  })
  .strict()
  .superRefine((product, context) => {
    if (product.demo && !SAMPLE_PRODUCTS.some((sample) => sample.id === product.id))
      context.addIssue({ code: 'custom', message: 'Unknown example product.' });
    if (!product.demo && SAMPLE_PRODUCTS.some((sample) => sample.id === product.id))
      context.addIssue({ code: 'custom', message: 'Example product identifiers are reserved.' });
    if (new Set(product.specs.map((spec) => spec.label)).size !== product.specs.length)
      context.addIssue({ code: 'custom', message: 'Duplicate specification labels.' });
  });
export const importSchema = z
  .object({ products: z.array(savedProductSchema).min(1).max(MAX_GUEST_SAVES) })
  .strict()
  .refine(
    (value) => new Set(value.products.map((product) => product.id)).size === value.products.length,
  );
export function parseProduct(body: unknown): SavedProductInput {
  const parsed = savedProductSchema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, 'INVALID_PRODUCT', 'Invalid saved product details.');
  const canonical = parsed.data.demo
    ? SAMPLE_PRODUCTS.find((product) => product.id === parsed.data.id)
    : undefined;
  return canonical
    ? {
        id: canonical.id,
        name: canonical.name,
        brand: canonical.brand,
        model: canonical.model,
        variant: canonical.variant,
        category: canonical.category,
        specs: canonical.specs,
        demo: true,
      }
    : parsed.data;
}
export function hydrateProduct(product: SavedProductInput): Product {
  const canonical = product.demo
    ? SAMPLE_PRODUCTS.find((sample) => sample.id === product.id)
    : undefined;
  if (canonical) return canonical;
  const art =
    product.category === 'Mobiles'
      ? 'phone'
      : product.category === 'Laptops'
        ? 'laptop'
        : product.category === 'Headphones'
          ? 'headphones'
          : product.category === 'Home Appliances'
            ? 'appliance'
            : 'bag';
  return { ...product, ...(product.selectedCandidate ? { imageSearch: true } : {}), demo: false, art, offers: [], history: [], pros: [] };
}
export interface SavedProductsRepository {
  list(uid: string): Promise<SavedProductInput[]>;
  save(uid: string, product: SavedProductInput): Promise<void>;
  remove(uid: string, id: string): Promise<void>;
  import(uid: string, products: SavedProductInput[]): Promise<void>;
  ready(): Promise<void>;
  close(): Promise<void>;
}
