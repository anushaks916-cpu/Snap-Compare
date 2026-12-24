import { categoryFromTitle, explicitProductDetails, explicitBrandFromTitle } from '../../src/app/models/product-category.js';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { productDestination } from '../../src/app/models/retailer-url.js';
import {
  RetailerLinks,
  directRetailerUrl,
  publicHttps,
  retailerHome,
  ResolveRetailer,
} from './retailer-links.js';
import { ApiError } from './errors.js';
import {
  MemorySearchCache,
  ProviderSearch,
  SearchCache,
  SearchQueue,
  SharedRequests,
} from './search-cache.js';
import { CATEGORIES } from '../../src/app/models/product.js';
import type { ShoppingQuery, ShoppingResult } from '../../src/app/models/shopping.js';
import type { Offer } from '../../src/app/models/product.js';
import {
  inspectListing,
  conflictingConfiguration,
  modelInTitle,
  closeAlternative,
  alternativeSearch,
} from './listing-match.js';

export const shoppingSchema = z
  .object({
    similar: z.boolean().optional(),
    selectedTitle: z.string().trim().min(2).max(300).optional(),
    listingUrl: z.string().max(4096).refine((value) => !!productDestination(value), 'Use a product listing URL.').optional(),
    name: z.string().trim().min(2).max(160),
    brand: z.string().trim().max(80),
    model: z.string().trim().max(100),
    variant: z.string().trim().max(160),
    category: z.enum(CATEGORIES),
    specs: z
      .array(
        z
          .object({ label: z.string().trim().min(1).max(40), value: z.string().trim().max(100) })
          .strict(),
      )
      .max(8),
  })
  .strict();
export type SearchOffers = (query: ShoppingQuery, signal: AbortSignal) => Promise<ShoppingResult>;
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const fashionCategory = (query: ShoppingQuery) =>
  ['Shoes', 'Fashion & Accessories'].includes(query.category);
function fashionStyle(query: ShoppingQuery) {
  const text =
    `${query.name} ${query.variant} ${query.specs.map((spec) => spec.value).join(' ')}`.toLowerCase();
  const groups: [string, RegExp][] = [
    ['t shirt', /\bt[\s-]?shirt\b|\btee\b|\bjersey\b/],
    ['hoodie', /\bhoodie\b|\bhooded\b/],
    ['sweatshirt', /\bsweatshirt\b/],
    ['sweater', /\b(sweater|jumper|pullover)\b/],
    ['shirt', /\bshirt\b/],
    ['dress', /\bdress\b/],
    ['jeans', /jeans|denim pants/],
    ['trousers', /trousers|pants/],
    ['sneakers', /sneakers|trainers|running shoes/],
    ['shoes', /\bshoes\b/],
    ['handbag', /handbag|shoulder bag|tote bag/],
  ];
  const kind = groups.find(([, pattern]) => pattern.test(text));
  const color = text.match(
    /\b(red|maroon|burgundy|navy|black|white|blue|green|pink|grey|gray|brown|beige)\b/,
  )?.[0];
  return { kind, color, text };
}
export function similarFashion(query: ShoppingQuery, title: string): boolean {
  if (!fashionCategory(query)) return false;
  const { kind, color, text } = fashionStyle(query);
  if (!kind || !kind[1].test(title.toLowerCase())) return false;
  if (/v[\s-]?neck/.test(text) && !/v[\s-]?neck/i.test(title)) return false;
  if (/jersey/.test(text) && !/jersey/i.test(title)) return false;
  if (/\bwom[ae]n(?:'?s)?\b/.test(text) && /\bmen(?:'?s)?\b/i.test(title) && !/\bwom[ae]n|unisex/i.test(title)) return false;
  if (/\bmen(?:'?s)?\b/.test(text) && /\bwom[ae]n(?:'?s)?\b/i.test(title) && !/unisex/i.test(title)) return false;
  if (/\b(plain|solid)\b/.test(text) && /\b(gingham|striped|stripes|floral|graphic|printed|checkered|checked|patchwork)\b/i.test(title)) return false;
  if (/colou?r[\s-]?block/.test(text) && !/colou?r[\s-]?block|contrast|two[\s-]?tone/i.test(title)) return false;
  if (kind[0] === 'sweatshirt' && /\bhoodie\b|\bhooded\b/i.test(title)) return false;
  if (/\b(doll|costume|pattern|fabric|used|preowned)\b/i.test(title)) return false;
  if (color) {
    const family = ['red', 'maroon', 'burgundy'].includes(color)
      ? /\b(red|maroon|burgundy)\b/i
      : ['navy', 'blue'].includes(color)
        ? /\b(navy|blue)\b/i
      : ['gray', 'grey'].includes(color)
        ? /\b(gr[ae]y)\b/i
        : new RegExp(`\\b${color}\\b`, 'i');
    if (!family.test(title)) return false;
  }
  return true;
}

/** Lens already supplies visual evidence. Missing title details are unknown, not conflicts. */
export function compatibleVisualFashion(query: ShoppingQuery, title: string): boolean {
  if (!fashionCategory(query)) return true;
  if (/\b(doll|costume|sewing pattern|fabric by|used|preowned)\b/i.test(title)) return false;
  const requested = fashionStyle(query);
  const shown = fashionStyle({ ...query, name: title, variant: '', specs: [] });
  if (requested.kind && shown.kind && requested.kind[0] !== shown.kind[0]) return false;
  const family = (color?: string) =>
    color && ['red', 'maroon', 'burgundy'].includes(color) ? 'red'
      : color && ['blue', 'navy'].includes(color) ? 'blue'
        : color === 'gray' ? 'grey' : color;
  if (requested.color && shown.color && family(requested.color) !== family(shown.color)) return false;
  if (/\bv[\s-]?neck\b/.test(requested.text) && /\b(crew|round)[\s-]?neck\b/i.test(title)) return false;
  if (/\b(plain|solid)\b/.test(requested.text) && /\b(gingham|striped|floral|graphic|printed|checkered|patchwork)\b/i.test(title)) return false;
  return true;
}
export function officialBrandListing(query: ShoppingQuery, source: string, title: string): boolean {
  if (!fashionCategory(query) || query.model.trim() || !query.brand.trim()) return false;
  const brand = normalize(query.brand),
    retailer = normalize(source);
  if (retailer !== brand && retailer !== brand + 'india' && retailer !== brand + 'official')
    return false;
  const style = fashionStyle(query);
  return (
    !!style.kind &&
    style.kind[1].test(title.toLowerCase()) &&
    !conflictingConfiguration(query, title)
  );
}

/** Selected-title candidates remain unverified; wording overlap is never model/SKU proof. */
export function selectedListingCandidate(query: ShoppingQuery, title: string): boolean {
  if (!query.selectedTitle || query.model || !fashionCategory(query)) return false;
  if (!compatibleVisualFashion(query, title) || conflictingConfiguration(query, title)) return false;
  const tokens = (text: string) => new Set(text.split('|')[0].toLowerCase()
    .replace(/t[\s-]?shirts?/g, 'tshirt').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter((word) => word.length > 2 && !['the', 'for', 'and', 'with', 'women', 'woman', 'men', 'man', 'mens', 'womens', 'india', 'buy', 'online'].includes(word)));
  const wanted = tokens(query.selectedTitle), shown = tokens(title);
  if (wanted.size < 3) return false;
  const overlap = [...wanted].filter((word) => shown.has(word)).length;
  return overlap >= 3 && overlap / wanted.size >= 0.75;
}
function safeLink(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4096) return;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !url.hostname.includes('.') ||
      /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[)/.test(url.hostname)
    )
      return;
    return url.href;
  } catch {
    return;
  }
}

function electronicType(query: ShoppingQuery): [string, RegExp] | undefined {
  switch (query.category) {
    case 'Mobiles':
      return [
        'smartphone',
        /smartphone|\bphone\b|iphone|galaxy(?!\s*(tab|book|watch|buds))|pixel|oneplus/i,
      ];
    case 'Laptops':
      return ['laptop', /laptop|notebook|macbook|galaxy\s*book|vivobook|thinkpad/i];
    case 'Headphones':
      return ['headphones', /headphones|headset|earbuds|earphones|airpods/i];
    case 'Home Appliances': {
      const text = `${query.name} ${query.model}`;
      return [
        ['washing machine', /washing\s*machine|washer/i],
        ['refrigerator', /refrigerator|fridge/i],
        ['vacuum cleaner', /vacuum/i],
        ['microwave oven', /microwave/i],
        ['air conditioner', /air\s*conditioner|split\s*ac/i],
        ['dishwasher', /dishwasher/i],
        ['air purifier', /air\s*purifier/i],
        ['fan', /\bfan\b/i],
      ].find(([, pattern]) => (pattern as RegExp).test(text)) as [string, RegExp] | undefined;
    }
    default:
      return undefined;
  }
}
export function similarProduct(query: ShoppingQuery, title: string): boolean {
  if (fashionCategory(query)) return similarFashion(query, title);
  const type = electronicType(query);
  if (!type || !type[1].test(title)) return false;
  if (!closeAlternative(query, title)) return false;
  if (query.brand && !normalize(title).includes(normalize(query.brand))) return false;
  if (query.model && normalize(title).includes(normalize(query.model))) return false;
  if (
    /\b(case|cover|protector|replacement|charger|cable|refurbished|renewed|used|preowned|compatible with)\b/i.test(
      title,
    )
  )
    return false;
  return true;
}

export function matchesProduct(query: ShoppingQuery, title: string): boolean {
  const match = inspectListing(query, title);
  return !match.rejected && match.modelMatched && match.requestedDetailsPresent;
}

/** A listing without the exact SKU is shown separately, never used as a verified best price. */
export function possibleProduct(query: ShoppingQuery, title: string): boolean {
  if (conflictingConfiguration(query, title)) return false;
  const normalized = normalize(title);
  const brand = query.brand || query.name.trim().split(/\s+/)[0];
  if (!brand || !normalized.includes(normalize(brand))) return false;
  const requested = `${query.name} ${query.model} ${query.variant} ${query.specs.map((s) => s.value).join(' ')}`;
  if (/\b(case|cover|protector|replacement|refurbished|renewed|used|preowned|edge)\b/i.test(title))
    return false;
  // Laptop processor identifiers also work in translated Shopping titles.
  const processors = requested.match(/\b\d{4,5}[a-z]{1,3}\b/gi) || [];
  if (!processors.some((processor) => normalized.includes(normalize(processor)))) return false;
  const memory = requested.match(/\b\d+\s*(?:GB|TB)\b/gi) || [];
  // Require all requested capacities, allowing translated unit names in listings.
  const requestedCapacities = new Set(memory.map(normalize));
  const shownCapacities = [...title.matchAll(/\b(\d+)\s*(GB|TB|जीबी|टीबी)/gi)].map(
    (match) => `${match[1]}${/^(tb|टीबी)$/i.test(match[2]) ? 'tb' : 'gb'}`,
  );
  if (shownCapacities.some((capacity) => !requestedCapacities.has(capacity))) return false;
  return memory.length > 0;
}

/** The listing fields used below, so saved searches stay small. */
function listingFields(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  return Object.fromEntries(
    [
      'title',
      'source',
      'price',
      'extracted_price',
      'condition',
      'availability',
      'delivery',
      'link',
      'product_link',
      'immersive_product_page_token',
      'thumbnail',
      'serpapi_thumbnail',
    ]
      .filter((field) => item[field] !== undefined)
      .map((field) => [field, item[field]]),
  );
}

export function serpShopping(
  key: string,
  request: typeof fetch = fetch,
  searches: SearchCache = new MemorySearchCache(),
): SearchOffers & { resolve: ResolveRetailer } {
  const links = new RetailerLinks(key, request);
  const cache = new Map<string, { expires: number; value: ShoppingResult }>();
  const queue = new SearchQueue();
  const shared = new SharedRequests<ProviderSearch>();
  const fetchListings = async (search: string, signal: AbortSignal): Promise<ProviderSearch> => {
    const url = new URL('https://serpapi.com/search.json');
    url.search = new URLSearchParams({
      engine: 'google_shopping',
      q: search,
      gl: 'in',
      hl: 'en',
      google_domain: 'google.co.in',
      api_key: key,
    }).toString();
    const response = await request(url, { signal, redirect: 'error' });
    if (response.status === 401 || response.status === 403)
      throw new ApiError(
        503,
        'SHOPPING_KEY_REJECTED',
        'SerpApi rejected the server API key. Check the SerpApi dashboard.',
      );
    if (response.status === 429)
      throw new ApiError(
        503,
        'SHOPPING_QUOTA',
        'The price-search limit has been reached. Please try again later.',
      );
    if (!response.ok)
      throw new ApiError(
        502,
        'SHOPPING_UNAVAILABLE',
        'Price search is temporarily unavailable. Please try again.',
      );
    const body = (await response.json()) as {
      error?: unknown;
      shopping_results?: unknown[];
      search_metadata?: { status?: string };
    };
    if (body.error || body.search_metadata?.status === 'Error')
      throw new ApiError(
        502,
        'SHOPPING_UNAVAILABLE',
        'SerpApi could not complete this search. Please try again later.',
      );
    if (body.shopping_results !== undefined && !Array.isArray(body.shopping_results))
      throw new Error('Invalid results');
    return {
      results: (body.shopping_results || []).slice(0, 100).map(listingFields),
      checkedAt: new Date().toISOString(),
    };
  };
  const findListings = (search: string, signal: AbortSignal) =>
    shared.run(search.toLowerCase(), signal, async (sharedSignal) => {
      const saved = await searches.get(search);
      if (saved) return saved;
      const found = await queue.run(() => fetchListings(search, sharedSignal), sharedSignal);
      // Saving must not delay the shopper, and an empty result is worth asking for again.
      if (found.results.length) void searches.set(search, found);
      return found;
    });
  const searchOffers: SearchOffers = async (query, signal) => {
    // Recover explicit appliance SKU codes from full selected titles before shortening search terms.
    const title = query.selectedTitle || query.name;
    const category = categoryFromTitle(title, query.category);
    if (category === 'Home Appliances') {
      const details = explicitProductDetails(title, category);
      query = { ...query, category, model: query.model || details.model,
        brand: query.brand || explicitBrandFromTitle(title),
        specs: [...query.specs, ...details.specs.filter(spec => !query.specs.some(existing => existing.label.toLowerCase() === spec.label.toLowerCase()))] };
    }
    if (query.similar && query.category === 'Other')
      throw new ApiError(
        400,
        'INVALID_SEARCH',
        'Select a supported product category to search for alternatives.',
      );
    if (!key)
      throw new ApiError(
        503,
        'SHOPPING_NOT_CONFIGURED',
        'Price search is not configured yet. Add the SerpApi key on the server.',
      );
    const terms = [
      query.brand,
      query.model || query.name.includes('|')
        ? query.name.split('|')[0].split(/\s+/).slice(0, 3).join(' ')
        : query.name.slice(0, 120),
      query.model,
      ...query.specs
        .filter((spec) => ['storage', 'ram', 'capacity'].includes(spec.label.toLowerCase()))
        .map((spec) => spec.value),
      ...((query.name + ' ' + query.variant).match(/\b\d+\s*(?:GB|TB)\b/gi) || []),
    ]
      .filter(Boolean)
      .join(' ')
      .split(/\s+/);
    const seenTerms = new Set<string>();
    let search = terms
      .filter((term) => {
        const value = term.toLowerCase();
        if (seenTerms.has(value)) return false;
        seenTerms.add(value);
        return true;
      })
      .join(' ')
      .slice(0, 700);
    if (query.similar && !fashionCategory(query)) {
      const type = electronicType(query);
      if (!type)
        throw new ApiError(
          400,
          'INVALID_SEARCH',
          'Add the appliance type, such as washing machine or refrigerator, to the product name.',
        );
      search = alternativeSearch(query, type[0]);
    } else if (query.similar) {
      const style = fashionStyle(query);
      if (!style.kind)
        throw new ApiError(
          400,
          'INVALID_SEARCH',
          'Add the clothing or accessory type, such as T-shirt, hoodie or sneakers, to the product name.',
        );
      search = [
        style.color,
        /\bwom[ae]n(?:'?s)?\b/.test(style.text) ? 'women' : /\bmen(?:'?s)?\b/.test(style.text) ? 'men' : '',
        /v[\s-]?neck/.test(style.text) ? 'v neck' : '',
        /jersey/.test(style.text) ? 'jersey' : '',
        /colou?r[\s-]?block/.test(style.text) ? 'color block' : '',
        style.kind[0],
      ]
        .filter(Boolean)
        .join(' ');
    }
    const cacheKey = JSON.stringify(query);
    const cached = cache.get(cacheKey);
    if (cached && cached.expires > Date.now()) return cached.value;
    try {
      const { results, checkedAt } = await findListings(search, signal);
      const offers: Offer[] = [];
      const seen = new Set<string>();
      for (const raw of results) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        if (
          typeof item['title'] !== 'string' ||
          typeof item['source'] !== 'string' ||
          typeof item['extracted_price'] !== 'number' ||
          !Number.isFinite(item['extracted_price']) ||
          item['extracted_price'] <= 0
        )
          continue;
        const details = inspectListing(
          query,
          item['title'],
          typeof item['condition'] === 'string' ? item['condition'] : '',
        );
        if (query.similar && !['New', 'Not specified'].includes(details.condition)) continue;
        const exact = !query.similar && !details.rejected && matchesProduct(query, item['title']);
        const officialBrand =
          !query.similar && officialBrandListing(query, item['source'], item['title']);
        const nameMatch =
          query.name.trim().length >= 6 &&
          modelInTitle(query.name.split('|')[0].trim(), item['title']);
        const selectedMatch = !query.similar && selectedListingCandidate(query, item['title']);
        if (query.selectedTitle && query.brand && !normalize(item['title']).includes(normalize(query.brand)) && normalize(item['source']) !== normalize(query.brand)) continue;
        if (
          query.similar
            ? !similarProduct(query, item['title'])
            : details.rejected ||
              (!officialBrand &&
                !exact &&
                !details.modelMatched &&
                !nameMatch &&
                !selectedMatch &&
                !possibleProduct(query, item['title']))
        )
          continue;
        // gl=in is not proof of currency. Never label dollar/other-currency prices as INR.
        if (typeof item['price'] !== 'string' || !/(₹|\bINR\b|\bRs\.?\s)/i.test(item['price']))
          continue;
        if (/\b(from|starting|EMI|monthly|per month)\b|\/\s*(mo|month|mth)\b/i.test(item['price']))
          continue;
        if (/(?:-|–|\bto\b)\s*(?:₹|INR|Rs\.?|\d)/i.test(item['price'])) continue;
        const printedPrice = item['price'].match(/(?:₹|INR|Rs\.?)\s*([\d,]+(?:\.\d+)?)/i);
        if (
          !printedPrice ||
          Math.abs(Number(printedPrice[1].replaceAll(',', '')) - item['extracted_price']) > 0.02
        )
          continue;
        if (
          typeof item['availability'] === 'string' &&
          /out of stock|unavailable/i.test(item['availability'])
        )
          continue;
        const retailerLink =
          productDestination(directRetailerUrl(item['link'])) ||
          productDestination(directRetailerUrl(item['product_link']));
        const identity = safeLink(item['product_link']) || retailerLink;
        if (!identity || seen.has(`${item['source']}|${identity}`)) continue;
        seen.add(`${item['source']}|${identity}`);
        const retailerToken = retailerLink
          ? undefined
          : links.register(
              item['immersive_product_page_token'],
              item['source'],
              item['title'],
              item['extracted_price'],
            );
        offers.push({
          retailer: item['source'].slice(0, 100),
          title: item['title'].slice(0, 300),
          price: item['extracted_price'],
          delivery:
            typeof item['delivery'] === 'string'
              ? item['delivery'].slice(0, 200)
              : 'Check delivery and availability on the listing',
          url: retailerLink || undefined,
          retailerToken,
          storeUrl: retailerHome(item['source']),
          thumbnail: publicHttps(item['thumbnail']) || publicHttps(item['serpapi_thumbnail']),
          listingId: createHash('sha256').update(`${item['source']}|${identity}`).digest('hex'),
          linkType: retailerLink ? 'retailer' : 'shopping',
          match: query.similar ? 'alternative' : exact ? 'model' : 'possible',
          comparable: !query.similar && exact && details.comparable,
          condition: details.condition,
          configuration: details.configuration,
          matchReason: query.similar
            ? 'Different product. Compare specifications and final seller price independently.'
            : details.reason,
          checkedAt,
          officialBrand,
          ...(officialBrand
            ? {
                match: 'possible' as const,
                comparable: false,
                matchReason: `${query.brand} brand listing. The article, size and colour of the uploaded item are not confirmed.`,
              }
            : {}),
        });
      }
      const value: ShoppingResult = {
        offers: offers
          .sort((a, b) => {
            const rank = (offer: Offer) =>
              offer.comparable ? 0 : offer.officialBrand ? 1 : offer.match === 'model' ? 2 : 3;
            return rank(a) - rank(b) || a.price - b.price;
          })
          .slice(0, 12),
        currency: 'INR',
        checkedAt,
      };
      if (cache.size >= 200) cache.delete(cache.keys().next().value!);
      cache.set(cacheKey, { expires: Date.now() + 15 * 60_000, value });
      return value;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal.aborted)
        throw new ApiError(
          504,
          'SHOPPING_TIMEOUT',
          'Price search took too long. Please try again.',
        );
      throw new ApiError(
        502,
        'SHOPPING_UNAVAILABLE',
        'Price search could not connect. Please try again.',
      );
    }
  };
  return Object.assign(searchOffers, { resolve: links.resolve.bind(links) });
}
