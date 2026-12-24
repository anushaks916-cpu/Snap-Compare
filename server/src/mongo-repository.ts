import { MongoClient, Collection } from 'mongodb';
import type { SavedProductInput } from '../../src/app/models/saved-product.js';
import { MAX_ACCOUNT_SAVES } from '../../src/app/models/saved-product.js';
import type { SavedProductsRepository } from './saved-products.js';
import { ApiError } from './errors.js';

interface Entry {
  product: SavedProductInput;
  savedAt: Date;
}
interface Wishlist {
  _id: string;
  items: Entry[];
  updatedAt: Date;
}

export class MongoSavedProducts implements SavedProductsRepository {
  private client?: MongoClient;
  private connecting?: Promise<Collection<Wishlist>>;
  constructor(
    private readonly uri: string,
    private readonly database: string,
  ) {}
  private collection() {
    if (!this.uri)
      return Promise.reject(
        new ApiError(
          503,
          'DATABASE_NOT_CONFIGURED',
          'Account saves are not connected yet. Your device saves are unchanged.',
        ),
      );
    if (!this.connecting) {
      this.client = new MongoClient(this.uri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
        waitQueueTimeoutMS: 5000,
      });
      const client = this.client;
      this.connecting = client
        .connect()
        .then(() => client.db(this.database).collection<Wishlist>('wishlists'))
        .catch(async () => {
          await client.close().catch(() => {});
          this.connecting = undefined;
          throw new ApiError(
            503,
            'DATABASE_UNAVAILABLE',
            'Account saves are temporarily unavailable. Please try again.',
          );
        });
    }
    return this.connecting;
  }
  private async execute<T>(
    operation: (collection: Collection<Wishlist>) => Promise<T>,
  ): Promise<T> {
    try {
      return await operation(await this.collection());
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        503,
        'DATABASE_UNAVAILABLE',
        'Account saves are temporarily unavailable. Please try again.',
      );
    }
  }
  private async ensure(collection: Collection<Wishlist>, uid: string) {
    try {
      await collection.updateOne(
        { _id: uid },
        { $setOnInsert: { items: [], updatedAt: new Date() } },
        { upsert: true },
      );
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
    }
  }
  async list(uid: string) {
    return this.execute(
      async (collection) =>
        (await collection.findOne({ _id: uid }, { projection: { items: 1 } }))?.items.map(
          (item) => item.product,
        ) || [],
    );
  }
  async save(uid: string, product: SavedProductInput) {
    return this.execute(async (collection) => {
      await this.ensure(collection, uid);
      const result = await collection.updateOne(
        {
          _id: uid,
          $or: [
            { 'items.product.id': product.id },
            { $expr: { $lt: [{ $size: '$items' }, MAX_ACCOUNT_SAVES] } },
          ],
        },
        [
          {
            $set: {
              items: {
                $concatArrays: [
                  { $literal: [{ product, savedAt: new Date() }] },
                  {
                    $filter: {
                      input: '$items',
                      as: 'item',
                      cond: { $ne: ['$$item.product.id', { $literal: product.id }] },
                    },
                  },
                ],
              },
              updatedAt: { $literal: new Date() },
            },
          },
        ],
      );
      if (!result.matchedCount)
        throw new ApiError(
          409,
          'SAVE_LIMIT',
          `Your account can hold ${MAX_ACCOUNT_SAVES} saved products. Remove one before saving another.`,
        );
    });
  }
  async remove(uid: string, id: string) {
    return this.execute(async (collection) => {
      await collection.updateOne({ _id: uid }, [
        {
          $set: {
            items: {
              $filter: {
                input: '$items',
                as: 'item',
                cond: { $ne: ['$$item.product.id', { $literal: id }] },
              },
            },
            updatedAt: { $literal: new Date() },
          },
        },
      ]);
    });
  }
  async import(uid: string, products: SavedProductInput[]) {
    return this.execute(async (collection) => {
      await this.ensure(collection, uid);
      const ids = products.map((product) => product.id);
      const existingIds = { $map: { input: '$items', as: 'item', in: '$$item.product.id' } };
      const result = await collection.updateOne(
        {
          _id: uid,
          $expr: {
            $lte: [{ $size: { $setUnion: [existingIds, { $literal: ids }] } }, MAX_ACCOUNT_SAVES],
          },
        },
        [
          {
            $set: {
              items: {
                $concatArrays: [
                  '$items',
                  {
                    $filter: {
                      input: {
                        $literal: products.map((product) => ({ product, savedAt: new Date() })),
                      },
                      as: 'candidate',
                      cond: { $not: [{ $in: ['$$candidate.product.id', existingIds] }] },
                    },
                  },
                ],
              },
              updatedAt: { $literal: new Date() },
            },
          },
        ],
      );
      if (!result.matchedCount)
        throw new ApiError(
          409,
          'SAVE_LIMIT',
          `Import would exceed the ${MAX_ACCOUNT_SAVES}-product account limit. Your device saves have not been removed.`,
        );
    });
  }
  async ready() {
    return this.execute(async () => {
      await this.client!.db(this.database).command({ ping: 1 });
    });
  }
  async close() {
    await this.client?.close();
    this.connecting = undefined;
    this.client = undefined;
  }
}
