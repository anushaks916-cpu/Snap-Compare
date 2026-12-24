import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { MongoSavedProducts } from '../src/mongo-repository.js';
import type { SavedProductInput } from '../../src/app/models/saved-product.js';

const uri = process.env.MONGODB_TEST_URI;
test(
  'MongoDB stores isolated lists, imports idempotently and enforces limits under concurrent writes',
  { skip: !uri },
  async () => {
    const database = `snapcompare_test_${randomUUID().replaceAll('-', '')}`;
    const repository = new MongoSavedProducts(uri!, database),
      client = new MongoClient(uri!, { serverSelectionTimeoutMS: 5000 });
    const product = (id: string): SavedProductInput => ({
      id,
      name: '$literal product name',
      brand: '',
      model: '',
      variant: '',
      category: 'Other',
      specs: [],
      demo: false,
    });
    try {
      await client.connect();
      await repository.ready();
      await repository.save('a', product('first'));
      assert.equal((await repository.list('a'))[0].name, '$literal product name');
      assert.deepEqual(await repository.list('b'), []);
      await repository.remove('b', 'first');
      assert.equal((await repository.list('a')).length, 1);
      await repository.import('a', [product('first'), product('second')]);
      await repository.import('a', [product('second')]);
      assert.equal((await repository.list('a')).length, 2);
      for (let i = 0; i < 97; i++) await repository.save('a', product(`fill-${i}`));
      const outcomes = await Promise.allSettled([
        repository.save('a', product('race-one')),
        repository.save('a', product('race-two')),
      ]);
      assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
      assert.equal((await repository.list('a')).length, 100);
      await assert.rejects(repository.import('a', [product('over-limit')]));
      assert.equal((await repository.list('a')).length, 100);
      await repository.remove('a', 'first');
      assert.equal((await repository.list('a')).length, 99);
    } finally {
      await repository.close();
      if (database.startsWith('snapcompare_test_')) await client.db(database).dropDatabase();
      await client.close();
    }
  },
);
