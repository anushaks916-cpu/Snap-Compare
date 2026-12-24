import { ApiError } from './errors.js';
import { parseImage, type RecognitionImage } from './recognition.js';
import { retailProductCandidate } from './product-pages.js';
import { publicHttps } from './retailer-links.js';
import { compatibleVisualFashion } from './shopping.js';
import type { ShoppingQuery } from '../../src/app/models/shopping.js';
import type { VisualCandidate } from '../../src/app/models/visual-candidate.js';

export function imageListingPrice(row: Record<string, unknown>, checkedAt: string): VisualCandidate['price'] {
  if (row['in_stock'] === false || !row['price'] || typeof row['price'] !== 'object') return;
  const price = row['price'] as Record<string, unknown>;
  if (typeof price['value'] !== 'string' || typeof price['extracted_value'] !== 'number') return;
  if (price['currency'] !== undefined && !/^(INR|₹|Rs\.?)$/i.test(String(price['currency']))) return;
  const match = /^(?:₹|INR|Rs\.?)\s*([\d,]+(?:\.\d{1,2})?)\s*\*?$/i.exec(price['value'].trim());
  const amount = price['extracted_value'];
  if (!match || !Number.isFinite(amount) || amount <= 0 || Math.abs(Number(match[1].replaceAll(',', '')) - amount) > 0.02) return;
  return { amount, currency: 'INR', checkedAt };
}
export type VisualSearch = (image: RecognitionImage, signal: AbortSignal, query?: ShoppingQuery) => Promise<VisualCandidate[]>;

export function serpVisualSearch(key: string, request: typeof fetch = fetch): VisualSearch {
  return async (input, signal, query) => {
    const image = parseImage(input);
    if (Buffer.byteLength(image.data, 'base64') > 500_000)
      throw new ApiError(400, 'VISUAL_IMAGE_TOO_LARGE', 'Choose a smaller photo for visual search.');
    if (!key) throw new ApiError(503, 'VISUAL_NOT_CONFIGURED', 'Visual search is not configured.');
    const form = new FormData();
    form.append('api_key', key);
    form.append('image', new Blob([Buffer.from(image.data, 'base64')], { type: image.mimeType }), 'product');
    const uploaded = await request('https://serpapi.com/image', { method: 'POST', body: form, signal });
    const upload = await uploaded.json().catch(() => null);
    if (!uploaded.ok || typeof upload?.image_id !== 'string' || !upload.image_id)
      throw new ApiError(502, 'VISUAL_UPLOAD_FAILED', 'Photo search could not upload the image. Please try again.');
    const url = new URL('https://serpapi.com/search.json');
    url.search = new URLSearchParams({ engine: 'google_lens', image_id: upload.image_id, api_key: key, type: 'visual_matches', country: 'in', hl: 'en' }).toString();
    const response = await request(url, { signal });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || body.error)
      throw new ApiError(502, 'VISUAL_SEARCH_FAILED', 'Visual search is unavailable. Text-based listings are still available.');
    const candidates: VisualCandidate[] = [];
    const seen = new Set<string>();
    const checkedAt = new Date().toISOString();
    for (const row of Array.isArray(body.visual_matches) ? body.visual_matches : []) {
      const destination = retailProductCandidate(row?.link, row?.title);
      if (!destination || seen.has(destination) || typeof row.title !== 'string' || !row.title.trim()) continue;
      if (query && !compatibleVisualFashion(query, row.title)) continue;
      seen.add(destination);
      candidates.push({
        title: row.title.slice(0, 300),
        retailer: typeof row.source === 'string' ? row.source.slice(0, 100) : new URL(destination).hostname,
        url: destination,
        ...(imageListingPrice(row, checkedAt) ? { price: imageListingPrice(row, checkedAt) } : {}),
        ...(typeof row.thumbnail === 'string' && publicHttps(row.thumbnail) ? { thumbnail: row.thumbnail } : {}),
      });
    }
    return candidates;
  };
}
