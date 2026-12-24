import { createHash } from 'node:crypto';
import { MongoClient, Collection } from 'mongodb';
import { ApiError } from './errors.js';
import { listingCondition } from './listing-match.js';
import { productDestination } from '../../src/app/models/retailer-url.js';
import type {
  ShoppingQuery,
  ShoppingResult,
  PriceObservation,
} from '../../src/app/models/shopping.js';

export interface PriceHistoryRepository {
  record(query: ShoppingQuery, result: ShoppingResult): Promise<void>;
  list(query: ShoppingQuery): Promise<PriceObservation[]>;
  close(): Promise<void>;
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
export function historyKey(query: ShoppingQuery): string {
  if (query.listingUrl) return hash(JSON.stringify({ policy: 'retailer-listing-v1',
    url: productDestination(query.listingUrl), title: (query.selectedTitle || query.name).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') }));
  return hash(
    JSON.stringify({
      category: query.category,
      matchPolicy: 2,
      condition:
        listingCondition(`${query.name} ${query.variant}`) === 'Not specified'
          ? 'New'
          : listingCondition(`${query.name} ${query.variant}`),
      brand: normalize(query.brand),
      model: normalize(query.model),
      variant: normalize(query.variant),
      name: query.model ? '' : normalize(query.name),
      specs: query.specs
        .filter((spec) => spec.value.trim())
        .map((spec) => [normalize(spec.label), normalize(spec.value)])
        .sort((a, b) => a[0].localeCompare(b[0])),
    }),
  );
}
interface StoredObservation extends Omit<PriceObservation, 'observedAt'> {
  _id: string;
  productKey: string;
  observedAt: Date;
}
export function observationsFor(query: ShoppingQuery, result: ShoppingResult): StoredObservation[] {
  if (query.listingUrl && !productDestination(query.listingUrl)) return [];
  if (query.similar || (!query.model.trim() && !query.listingUrl) || !Number.isFinite(Date.parse(result.checkedAt)))
    return [];
  const productKey = historyKey(query);
  return result.offers
    .filter(
      (offer) =>
        (query.listingUrl
          ? productDestination(offer.url) === productDestination(query.listingUrl) && normalize(offer.title || '') === normalize(query.selectedTitle || query.name)
          : offer.match === 'model' && offer.comparable === true) &&
        (offer.url || offer.listingId) &&
        Number.isFinite(offer.price) &&
        offer.price > 0,
    )
    .map((offer) => {
      const listingId =
        offer.listingId || hash(`${offer.retailer}|${offer.url}|${offer.title || ''}`);
      return {
        _id: hash(`${productKey}|${listingId}|${result.checkedAt}`),
        productKey,
        listingId,
        retailer: offer.retailer,
        title: offer.title || query.name,
        price: offer.price,
        observedAt: new Date(result.checkedAt),
      };
    });
}
export class MongoPriceHistory implements PriceHistoryRepository {
  private client?: MongoClient;
  private connecting?: Promise<Collection<StoredObservation>>;
  constructor(
    private readonly uri: string,
    private readonly database: string,
  ) {}
  private collection() {
    if (!this.uri)
      return Promise.reject(
        new ApiError(503, 'HISTORY_UNAVAILABLE', 'Recorded prices are temporarily unavailable.'),
      );
    if (!this.connecting) {
      const client = new MongoClient(this.uri, {
        serverSelectionTimeoutMS: 4000,
        connectTimeoutMS: 4000,
        maxPoolSize: 5,
      });
      this.client = client;
      this.connecting = (async () => {
        await client.connect();
        const collection = client
          .db(this.database)
          .collection<StoredObservation>('price_observations');
        await collection.createIndex({ productKey: 1, observedAt: -1 });
        await collection.createIndex({ observedAt: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });
        return collection;
      })().catch(async () => {
        this.connecting = undefined;
        await client.close();
        throw new ApiError(
          503,
          'HISTORY_UNAVAILABLE',
          'Recorded prices are temporarily unavailable.',
        );
      });
    }
    return this.connecting;
  }
  async record(query: ShoppingQuery, result: ShoppingResult) {
    const rows = observationsFor(query, result);
    if (!rows.length) return;
    try {
      const collection = await this.collection();
      await collection.bulkWrite(
        rows.map((row) => ({
          updateOne: { filter: { _id: row._id }, update: { $setOnInsert: row }, upsert: true },
        })),
        { ordered: false },
      );
    } catch {
      throw new ApiError(
        503,
        'HISTORY_UNAVAILABLE',
        'Recorded prices are temporarily unavailable.',
      );
    }
  }
  async list(query: ShoppingQuery): Promise<PriceObservation[]> {
    if (query.similar || (!query.model.trim() && !query.listingUrl)) return [];
    try {
      const collection = await this.collection();
      const rows = await collection
        .find({ productKey: historyKey(query) })
        .sort({ observedAt: -1 })
        .limit(500)
        .toArray();
      return rows.reverse().map(({ retailer, title, price, observedAt, listingId }) => ({
        retailer,
        title,
        price,
        observedAt: observedAt.toISOString(),
        listingId,
      }));
    } catch {
      throw new ApiError(
        503,
        'HISTORY_UNAVAILABLE',
        'Recorded prices are temporarily unavailable.',
      );
    }
  }
  async close() {
    await this.client?.close();
  }
}
