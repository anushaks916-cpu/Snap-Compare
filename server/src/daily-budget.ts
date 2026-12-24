import { Collection, Db, MongoClient } from 'mongodb';
import { ApiError } from './errors.js';

export type Provider = 'gemini' | 'serpapi';
export interface UsageStore {
  /** Atomically reserves one call. Returns false when the day's limit is already used. */
  reserve(provider: Provider, limit: number): Promise<boolean>;
  close(): Promise<void>;
}
const usageId = (provider: Provider) => `${provider}:${new Date().toISOString().slice(0, 10)}`;

export class MemoryUsage implements UsageStore {
  private readonly counts = new Map<string, number>();
  async reserve(provider: Provider, limit: number) {
    const id = usageId(provider);
    const used = this.counts.get(id) || 0;
    if (used >= limit) return false;
    for (const key of this.counts.keys())
      if (key.startsWith(`${provider}:`) && key !== id) this.counts.delete(key);
    this.counts.set(id, used + 1);
    return true;
  }
  async close() {}
}

interface DailyUsage {
  _id: string;
  count: number;
  createdAt: Date;
}
/** Counts survive restarts and are shared by every server using the same database. */
export class MongoUsage implements UsageStore {
  private client?: MongoClient;
  private connecting?: Promise<Collection<DailyUsage>>;
  private retryAt = 0;
  private readonly fallback = new MemoryUsage();
  constructor(
    private readonly uri: string,
    private readonly database: string,
  ) {}
  private collection() {
    if (!this.connecting) {
      const client = new MongoClient(this.uri, {
        serverSelectionTimeoutMS: 4000,
        connectTimeoutMS: 4000,
        maxPoolSize: 5,
      });
      this.client = client;
      this.connecting = (async () => {
        await client.connect();
        const collection = client.db(this.database).collection<DailyUsage>('provider_usage');
        await collection.createIndex({ createdAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });
        return collection;
      })().catch(async (error) => {
        this.connecting = undefined;
        await client.close();
        throw error;
      });
    }
    return this.connecting;
  }
  /** Shares this connection with the search cache. Fails at once while the database is down. */
  async db(): Promise<Db> {
    if (!this.uri || Date.now() < this.retryAt) throw new Error('Database unavailable');
    try {
      await this.collection();
      return this.client!.db(this.database);
    } catch (error) {
      this.retryAt = Date.now() + 60_000;
      throw error;
    }
  }
  async reserve(provider: Provider, limit: number) {
    if (limit <= 0) return false;
    // While the database is down, still enforce the limit within this process.
    if (!this.uri || Date.now() < this.retryAt) return this.fallback.reserve(provider, limit);
    try {
      const collection = await this.collection();
      // At the limit the filter matches nothing, so the upsert collides with the existing _id.
      await collection.updateOne(
        { _id: usageId(provider), count: { $lt: limit } },
        { $inc: { count: 1 }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true },
      );
      return true;
    } catch (error) {
      if ((error as { code?: unknown })?.code === 11000) return this.reserveExisting(provider, limit);
      this.retryAt = Date.now() + 60_000;
      return this.fallback.reserve(provider, limit);
    }
  }
  /** Tells a used-up limit apart from two first calls of the day racing to create the record. */
  private async reserveExisting(provider: Provider, limit: number) {
    try {
      const result = await (
        await this.collection()
      ).updateOne({ _id: usageId(provider), count: { $lt: limit } }, { $inc: { count: 1 } });
      return result.modifiedCount === 1;
    } catch {
      return false;
    }
  }
  async close() {
    await this.client?.close();
  }
}

/** A fetch that counts billable provider calls and refuses them once the daily limit is used. */
export function budgetedFetch(
  provider: Provider,
  limit: number,
  usage: UsageStore,
  request: typeof fetch = fetch,
): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    // Uploading a photo to SerpApi is not itself a search.
    const billable = !(provider === 'serpapi' && url.pathname === '/image');
    if (billable && !(await usage.reserve(provider, limit)))
      throw new ApiError(
        503,
        'DAILY_LIMIT',
        'SnapCompare has reached its search limit for today. Please try again tomorrow.',
      );
    return request(input, init);
  };
}
