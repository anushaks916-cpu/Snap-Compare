import { createHash } from 'node:crypto';
import { ApiError } from './errors.js';
import { inspectListing, conflictingConfiguration } from './listing-match.js';
import { productDestination } from '../../src/app/models/retailer-url.js';
import type { ShoppingQuery, PriceObservation } from '../../src/app/models/shopping.js';

export interface ImportedHistory { observations: PriceObservation[]; message: string }
export type ImportHistory = (query: ShoppingQuery, signal: AbortSignal) => Promise<ImportedHistory>;
const unavailable = (message = 'Google did not provide INR history for a confirmed matching product and variant. Recorded SnapCompare history remains available.'): ImportedHistory => ({ observations: [], message });

export function parseGoogleHistory(query: ShoppingQuery, product: any): ImportedHistory {
  if (!product || typeof product.title !== 'string') return unavailable();
  const details = [product.title, ...(Array.isArray(product.product_attributes) ? product.product_attributes.map((entry: any) => `${entry.name}: ${entry.value}`) : [])].join(' ');
  if (conflictingConfiguration(query, details)) return unavailable();
  if (query.model) {
    const inspected = inspectListing(query, details);
    if (inspected.rejected || !inspected.modelMatched || !inspected.requestedDetailsPresent) return unavailable();
  } else {
    // Without a model, require the exact retailer URL and the same listing title in Google's stores.
    const title = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!query.listingUrl || !(Array.isArray(product.stores) && product.stores.some((store: any) =>
      productDestination(store.link) === productDestination(query.listingUrl) &&
      typeof store.title === 'string' && title(store.title) === title(query.selectedTitle || query.name)))) return unavailable();
  }
  const insight = product.price_insights;
  if (!insight || insight.currency !== 'INR' || !Array.isArray(insight.stores)) return unavailable();
  const observations: PriceObservation[] = [];
  const seen = new Set<string>();
  for (const store of insight.stores) {
    if (typeof store.name !== 'string' || !Array.isArray(store.prices)) continue;
    const listingId = 'google:' + createHash('sha256').update(`${product.title}|${store.name}`).digest('hex');
    for (const point of store.prices) {
      if (typeof point.date !== 'string' || !/^(?:[A-Za-z]{3,9} \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2})$/.test(point.date)) continue;
      const date = Date.parse(point.date + ' UTC');
      if (!Number.isFinite(date) || date > Date.now() || typeof point.price !== 'number' || !Number.isFinite(point.price) || point.price <= 0) continue;
      const id = `${listingId}|${date}`;
      if (seen.has(id)) continue;
      seen.add(id);
      observations.push({ retailer: store.name.slice(0, 100), title: product.title.slice(0, 300), price: point.price, observedAt: new Date(date).toISOString(), listingId });
    }
  }
  observations.sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  return observations.length ? { observations, message: 'Historical INR prices supplied by Google Product via SerpApi. Store history may combine offers; confirm the exact variant on the retailer page.' } : unavailable();
}

export function serpImportedHistory(key: string, request: typeof fetch = fetch): ImportHistory {
  const cache = new Map<string, { until: number; result: ImportedHistory }>();
  let active = false;
  return async (query, signal) => {
    if (!key) throw new ApiError(503, 'HISTORY_IMPORT_UNAVAILABLE', 'Google history lookup is not configured.');
    if (!query.model && !query.listingUrl) return unavailable('Select a retailer listing or enter the exact model before checking Google history.');
    const cacheKey = JSON.stringify(query);
    const cached = cache.get(cacheKey);
    if (cached && cached.until > Date.now()) return cached.result;
    if (active) throw new ApiError(503, 'HISTORY_IMPORT_BUSY', 'Google history lookup is busy. Try again shortly.');
    active = true;
    const search = async (parameters: Record<string, string>) => {
      const url = new URL('https://serpapi.com/search.json');
      url.search = new URLSearchParams({ ...parameters, api_key: key, gl: 'in', hl: 'en' }).toString();
      const response = await request(url, { signal, redirect: 'error' });
      const body = await response.json();
      if (!response.ok || body.error) throw new Error('Provider lookup unavailable');
      return body;
    };
    try {
      const seen = new Set<string>();
      const terms = [query.brand, query.model, query.name, query.variant, ...query.specs.map((spec) => spec.value)].filter(Boolean).join(' ').split(/\s+/)
        .filter((term) => { const value = term.toLowerCase(); if (seen.has(value)) return false; seen.add(value); return true; }).join(' ').slice(0, 700);
      const shopping = await search({ engine: 'google_shopping', q: terms, google_domain: 'google.co.in' });
      const row = (Array.isArray(shopping.shopping_results) ? shopping.shopping_results : []).find((row: any) => {
        if (!/^\d{5,30}$/.test(String(row.product_id)) || typeof row.title !== 'string') return false;
        if (query.model) { const match = inspectListing(query, row.title); return !match.rejected && match.modelMatched && match.requestedDetailsPresent; }
        return query.listingUrl && productDestination(row.link) === productDestination(query.listingUrl) && !conflictingConfiguration(query, row.title);
      });
      const result = row ? parseGoogleHistory(query, (await search({ engine: 'google_product', product_id: String(row.product_id) })).product_results) : unavailable();
      if (cache.size >= 200) cache.delete(cache.keys().next().value!);
      cache.set(cacheKey, { until: Date.now() + 60 * 60_000, result });
      return result;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(502, 'HISTORY_IMPORT_UNAVAILABLE', 'Google history could not be loaded. Your recorded listing history is still available.');
    } finally { active = false; }
  };
}
