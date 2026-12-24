import { createHash } from 'node:crypto';
import type { Collection, Db } from 'mongodb';
import { ApiError } from './errors.js';

/** Unfiltered provider listings for one search text, before matching against a product. */
export interface ProviderSearch {
  results: unknown[];
  checkedAt: string;
}
export interface SearchCache {
  get(search: string): Promise<ProviderSearch | undefined>;
  set(search: string, value: ProviderSearch): Promise<void>;
}
export const SEARCH_CACHE_MS = 6 * 60 * 60_000;
const searchId = (search: string) =>
  createHash('sha256').update(search.trim().toLowerCase()).digest('hex');
const fresh = (value: ProviderSearch) => Date.parse(value.checkedAt) + SEARCH_CACHE_MS > Date.now();

export class MemorySearchCache implements SearchCache {
  private readonly entries = new Map<string, ProviderSearch>();
  async get(search: string) {
    const value = this.entries.get(searchId(search));
    return value && fresh(value) ? value : undefined;
  }
  async set(search: string, value: ProviderSearch) {
    if (this.entries.size >= 50) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(searchId(search), value);
  }
}

interface StoredSearch extends ProviderSearch {
  _id: string;
  expiresAt: Date;
}
/** Survives restarts. Every failure is a cache miss: prices must load without the database. */
export class MongoSearchCache implements SearchCache {
  private indexed?: Promise<unknown>;
  constructor(private readonly connect: () => Promise<Db>) {}
  private async collection(): Promise<Collection<StoredSearch>> {
    const collection = (await this.connect()).collection<StoredSearch>('shopping_searches');
    this.indexed ||= collection
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      .catch(() => (this.indexed = undefined));
    await this.indexed;
    return collection;
  }
  async get(search: string) {
    try {
      const row = await (
        await this.collection()
      ).findOne({ _id: searchId(search) }, { maxTimeMS: 2000 });
      return row && fresh(row) ? { results: row.results, checkedAt: row.checkedAt } : undefined;
    } catch {
      return undefined;
    }
  }
  async set(search: string, value: ProviderSearch) {
    try {
      await (
        await this.collection()
      ).updateOne(
        { _id: searchId(search) },
        { $set: { ...value, expiresAt: new Date(Date.parse(value.checkedAt) + SEARCH_CACHE_MS) } },
        { upsert: true },
      );
    } catch {
      // The search already succeeded; it is simply not reused later.
    }
  }
}

/** Runs a few provider searches at once. Extra searches wait their turn instead of failing. */
export class SearchQueue {
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(
    private readonly limit = 4,
    private readonly maxWaiting = 20,
  ) {}
  async run<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted();
    if (this.active < this.limit) this.active++;
    else {
      if (this.waiting.length >= this.maxWaiting)
        throw new ApiError(503, 'SHOPPING_BUSY', 'Price search is busy. Please try again shortly.');
      // A finishing search hands its slot straight to the next one, so `active` stays the same.
      await new Promise<void>((resolve, reject) => {
        const start = () => {
          signal.removeEventListener('abort', leave);
          resolve();
        };
        const leave = () => {
          this.waiting.splice(this.waiting.indexOf(start), 1);
          reject(signal.reason);
        };
        this.waiting.push(start);
        signal.addEventListener('abort', leave, { once: true });
      });
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}

/** Lets identical simultaneous requests share one result. Work stops once nobody is waiting. */
export class SharedRequests<T> {
  private readonly entries = new Map<
    string,
    { controller: AbortController; users: number; promise: Promise<T> }
  >();
  async run(key: string, signal: AbortSignal, start: (signal: AbortSignal) => Promise<T>) {
    signal.throwIfAborted();
    let entry = this.entries.get(key);
    if (!entry) {
      const controller = new AbortController();
      const created = { controller, users: 0, promise: start(controller.signal) };
      const remove = () => {
        if (this.entries.get(key) === created) this.entries.delete(key);
      };
      created.promise.then(remove, remove);
      this.entries.set(key, created);
      entry = created;
    }
    entry.users++;
    let leave!: () => void;
    try {
      return await Promise.race([
        entry.promise,
        new Promise<never>((_, reject) => {
          leave = () => reject(signal.reason);
          signal.addEventListener('abort', leave, { once: true });
        }),
      ]);
    } finally {
      signal.removeEventListener('abort', leave);
      if (--entry.users === 0 && this.entries.get(key) === entry) {
        this.entries.delete(key);
        entry.controller.abort();
      }
    }
  }
}
