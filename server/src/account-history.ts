import { MongoClient } from 'mongodb';
import type { SavedProductInput } from '../../src/app/models/saved-product.js';
import { ApiError } from './errors.js';

export type HistoryEntry = SavedProductInput & { image?: string };
export interface AccountHistoryRepository {
  list(uid: string): Promise<HistoryEntry[]>;
  save(uid: string, product: HistoryEntry): Promise<void>;
  remove(uid: string, id: string): Promise<void>;
  clear(uid: string): Promise<void>;
}
interface HistoryDocument { _id: string; items: HistoryEntry[] }
export class MongoAccountHistory implements AccountHistoryRepository {
  private readonly client: MongoClient;
  constructor(private readonly uri: string, private readonly database: string) {
    this.client = new MongoClient(uri || 'mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 5000 });
  }
  private async run<T>(operation: (collection: ReturnType<MongoClient['db']>) => Promise<T>) {
    if (!this.uri) throw new ApiError(503, 'DATABASE_NOT_CONFIGURED', 'Account history is not connected yet.');
    try { return await operation(this.client.db(this.database)); }
    catch { throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Account history is temporarily unavailable. Please try again.'); }
  }
  list(uid: string) {
    return this.run(async db => (await db.collection<HistoryDocument>('account_history').findOne({ _id: uid }))?.items || []);
  }
  async save(uid: string, product: HistoryEntry) {
    await this.run(async db => {
      // One atomic document per verified UID; 30 bounded previews stay below MongoDB's document limit.
      await db.collection<HistoryDocument>('account_history').updateOne({ _id: uid }, [{ $set: {
        items: { $slice: [{ $concatArrays: [{ $literal: [product] }, { $filter: {
          input: { $ifNull: ['$items', []] }, as: 'item',
          cond: { $and: [ { $ne: ['$$item.id', { $literal: product.id }] },
            ...(product.selectedCandidate ? [{ $ne: ['$$item.selectedCandidate.url', { $literal: product.selectedCandidate.url }] }] : []) ] },
        } }] }, 30] },
      } }], { upsert: true });
    });
  }
  async remove(uid: string, id: string) {
    await this.run(async db => { await db.collection<HistoryDocument>('account_history').updateOne({ _id: uid }, [
      { $set: { items: { $filter: { input: '$items', as: 'item', cond: { $ne: ['$$item.id', { $literal: id }] } } } } },
    ]); });
  }
  async clear(uid: string) {
    await this.run(async db => { await db.collection<HistoryDocument>('account_history').deleteOne({ _id: uid }); });
  }
  async close() { await this.client.close(); }
}
