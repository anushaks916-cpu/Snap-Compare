import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { ApiError } from './errors.js';
import { productDestination } from '../../src/app/models/retailer-url.js';

export type ResolveRetailer = (id: string, signal: AbortSignal) => Promise<string>;
export function publicHttps(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4096) return;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !url.hostname.includes('.') ||
      /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[)/.test(url.hostname) ||
      /\.(local|internal|localhost)$/.test(url.hostname)
    )
      return;
    const octets = url.hostname.split('.').map(Number);
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return;
    return url.href;
  } catch {
    return;
  }
}
const searchHost = (host: string) =>
  /(^|\.)(google\.(com(?:\.[a-z]{2})?|co\.[a-z]{2}|[a-z]{2,3})|googleadservices\.com|googleusercontent\.com|gstatic\.com|serpapi\.com)$/i.test(
    host,
  );
export function directRetailerUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try {
    let url = new URL(value);
    for (let i = 0; i < 2 && searchHost(url.hostname); i++) {
      const target =
        url.searchParams.get('url') || url.searchParams.get('q') || url.searchParams.get('adurl');
      if (!target || !/^https?:\/\//i.test(target)) return;
      url = new URL(target);
    }
    if (searchHost(url.hostname)) return;
    if (url.protocol === 'http:') url.protocol = 'https:';
    return publicHttps(url.href);
  } catch {
    return;
  }
}
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
function merchant(value: string) {
  const name = value.toLowerCase();
  for (const known of [
    'amazon',
    'myntra',
    'flipkart',
    'ajio',
    'nykaa',
    'meesho',
    'tatacliq',
    'zara',
  ])
    if (new RegExp(`\\b${known}\\b`).test(name)) return known;
  return normalize(name.replace(/\.(com|in|co\.in)\b/g, ''));
}
export function retailerHome(name: string): string | undefined {
  return (
    {
      myntra: 'https://www.myntra.com/',
      amazon: 'https://www.amazon.in/',
      flipkart: 'https://www.flipkart.com/',
      ajio: 'https://www.ajio.com/',
      nykaa: 'https://www.nykaa.com/',
      meesho: 'https://www.meesho.com/',
      tatacliq: 'https://www.tatacliq.com/',
      zara: 'https://www.zara.com/in/',
    } as Record<string, string>
  )[merchant(name)];
}
export function sameRetailerListing(expectedTitle: string, storeTitle: string): boolean {
  const expected = expectedTitle
    .toLowerCase()
    .replace(/\bby\s*(myntra|amazon|flipkart|ajio)\b/g, '');
  if (/v[\s-]?neck/.test(expected) && !/v[\s-]?neck/i.test(storeTitle)) return false;
  if (/\bjersey\b/.test(expected) && !/\bjersey\b/i.test(storeTitle)) return false;
  const tokens = (expected.match(/[a-z0-9]+/g) || []).filter(
    (token) =>
      token.length > 1 &&
      ![
        'the',
        'for',
        'with',
        'and',
        'men',
        'mens',
        'women',
        'womens',
        'shirt',
        'tshirt',
        'neck',
        'by',
        'size',
        'fit',
      ].includes(token),
  );
  const actual = normalize(storeTitle);
  return tokens.length >= 2 && tokens.every((token) => actual.includes(token));
}
interface LinkEntry {
  pageToken: string;
  retailer: string;
  title: string;
  price: number;
  expires: number;
  url?: string;
}
export class RetailerLinks {
  private readonly entries = new Map<string, LinkEntry>();
  private active = 0;
  constructor(
    private readonly key: string,
    private readonly request: typeof fetch = fetch,
  ) {}
  register(pageToken: unknown, retailer: string, title: string, price: number): string | undefined {
    if (typeof pageToken !== 'string' || !pageToken.length || pageToken.length > 16000) return;
    if (this.entries.size >= 500) this.entries.delete(this.entries.keys().next().value!);
    const entry = { pageToken, retailer, title, price, expires: Date.now() + 15 * 60_000 };
    const payload = Buffer.from(JSON.stringify(entry)).toString('base64url');
    const signature = createHmac(
      'sha256',
      createHash('sha256')
        .update('snapcompare:retailer-link:v1:' + this.key)
        .digest(),
    )
      .update(payload)
      .digest('base64url');
    const id = payload + '.' + signature;
    if (id.length > 8000) return;
    this.entries.set(id, entry);
    return id;
  }
  async resolve(id: string, signal: AbortSignal): Promise<string> {
    let entry = this.entries.get(id);
    if (!entry && this.key && id.length <= 8000) {
      try {
        const [payload, signature, ...extra] = id.split('.');
        const expected = createHmac(
          'sha256',
          createHash('sha256')
            .update('snapcompare:retailer-link:v1:' + this.key)
            .digest(),
        )
          .update(payload)
          .digest();
        const actual = Buffer.from(signature || '', 'base64url');
        if (extra.length || actual.length !== expected.length || !timingSafeEqual(actual, expected))
          throw new Error('Invalid signature');
        const candidate = JSON.parse(
          Buffer.from(payload, 'base64url').toString('utf8'),
        ) as LinkEntry;
        if (
          typeof candidate.pageToken !== 'string' ||
          candidate.pageToken.length > 16000 ||
          typeof candidate.retailer !== 'string' ||
          typeof candidate.title !== 'string' ||
          typeof candidate.price !== 'number' ||
          !Number.isFinite(candidate.price) ||
          typeof candidate.expires !== 'number' ||
          candidate.expires > Date.now() + 16 * 60_000
        )
          throw new Error('Invalid entry');
        entry = {
          pageToken: candidate.pageToken,
          retailer: candidate.retailer,
          title: candidate.title,
          price: candidate.price,
          expires: candidate.expires,
        };
        if (this.entries.size >= 500) this.entries.delete(this.entries.keys().next().value!);
        this.entries.set(id, entry);
      } catch {
        throw new ApiError(
          410,
          'RETAILER_LINK_EXPIRED',
          'This listing link expired. Refresh the prices and try again.',
        );
      }
    }
    if (!entry || entry.expires < Date.now())
      throw new ApiError(
        410,
        'RETAILER_LINK_EXPIRED',
        'This listing link expired. Refresh the prices and try again.',
      );
    if (entry.url) return entry.url;
    if (this.active >= 2)
      throw new ApiError(
        503,
        'RETAILER_LINK_BUSY',
        'The retailer link is busy. Please try again shortly.',
      );
    this.active++;
    try {
      const url = new URL('https://serpapi.com/search.json');
      url.search = new URLSearchParams({
        engine: 'google_immersive_product',
        page_token: entry.pageToken,
        api_key: this.key,
      }).toString();
      const response = await this.request(url, { signal, redirect: 'error' });
      if (!response.ok) throw new Error('Provider unavailable');
      const body = (await response.json()) as { product_results?: { stores?: unknown[] } };
      for (const raw of (body.product_results?.stores || []).slice(0, 30)) {
        if (!raw || typeof raw !== 'object') continue;
        const store = raw as Record<string, unknown>;
        if (
          typeof store['name'] !== 'string' ||
          merchant(store['name']) !== merchant(entry.retailer) ||
          typeof store['title'] !== 'string' ||
          !sameRetailerListing(entry.title, store['title'])
        )
          continue;
        // Never attach one seller's price to another seller or a different configuration.
        if (
          typeof store['extracted_price'] !== 'number' ||
          Math.abs(store['extracted_price'] - entry.price) > 0.02 ||
          typeof store['price'] !== 'string' ||
          !/(₹|\bINR\b|\bRs\.?\s)/i.test(store['price'])
        )
          continue;
        const direct = productDestination(directRetailerUrl(store['link']));
        if (direct) {
          entry.url = direct;
          return direct;
        }
      }
      throw new ApiError(
        404,
        'RETAILER_LINK_UNAVAILABLE',
        'A matching direct retailer link is unavailable. Refresh prices or choose another listing.',
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        502,
        'RETAILER_LINK_UNAVAILABLE',
        'The retailer link could not be loaded. Try again or choose another listing.',
      );
    } finally {
      this.active--;
    }
  }
}
