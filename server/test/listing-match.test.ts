import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inspectListing,
  conflictingConfiguration,
  modelInTitle,
  closeAlternative,
  listingCondition,
} from '../src/listing-match.js';
import { serpShopping } from '../src/shopping.js';
import type { ShoppingQuery } from '../../src/app/models/shopping.js';

const phone: ShoppingQuery = {
  name: 'Samsung Galaxy S24',
  brand: 'Samsung',
  model: 'S24',
  variant: '128GB Black',
  category: 'Mobiles',
  specs: [
    { label: 'Storage', value: '128GB' },
    { label: 'Color', value: 'Black' },
  ],
};
test('model codes require complete boundaries, not substring or scattered token matches', () => {
  assert.equal(modelInTitle('S24', 'Samsung S240'), false);
  assert.equal(inspectListing(phone, 'Samsung Galaxy S24+ 128GB Black New').rejected, true);
  assert.equal(inspectListing(phone, 'Samsung Galaxy S24').rejected, true);
  assert.equal(modelInTitle('WH-1000XM5', 'Sony WF-1000XM5 White'), false);
  assert.equal(modelInTitle('WH-1000XM5', 'Sony WH1000XM5 Black'), true);
  assert.equal(modelInTitle('NP750XGJ-LG7IN', 'Samsung NP750XGJ-LG9IN'), false);
});
test('conflicting storage, color, tier and condition never fall back to uncertain matches', () => {
  for (const title of [
    'Samsung S24 256GB Black New',
    'Samsung S24 128GB Blue New',
    'Samsung S24 Ultra 128GB Black New',
    'Samsung S24 Plus 128GB Black New',
    'Samsung S24 128GB Black Refurbished',
    'Samsung S24 128GB Black Open box',
  ]) {
    assert.equal(conflictingConfiguration(phone, title), true, title);
    assert.equal(inspectListing(phone, title).comparable, false, title);
  }
});
test('unknown condition, unknown selected capacity/color and missing listing details cannot be compared', () => {
  assert.equal(inspectListing(phone, 'Samsung S24 128GB Black New').comparable, true);
  assert.equal(inspectListing(phone, 'Samsung S24 128GB Black').comparable, false);
  assert.equal(
    inspectListing({ ...phone, variant: '', specs: [] }, 'Samsung S24 128GB Black New').comparable,
    false,
  );
  assert.equal(inspectListing(phone, 'Samsung S24 New').comparable, false);
  assert.equal(listingCondition('Samsung S24 in New Delhi'), 'Not specified');
});
test('laptop RAM/storage roles and processor codes cannot be swapped or downgraded silently', () => {
  const laptop: ShoppingQuery = {
    name: 'Samsung Galaxy Book4 i5 1335U',
    brand: 'Samsung',
    model: 'NP750XGJ-LG7IN',
    variant: '',
    category: 'Laptops',
    specs: [
      { label: 'RAM', value: '16GB' },
      { label: 'Storage', value: '512GB' },
    ],
  };
  assert.equal(conflictingConfiguration(laptop, 'Samsung NP750XGJ-LG7IN 8GB RAM 512GB SSD'), true);
  assert.equal(conflictingConfiguration(laptop, 'Samsung NP750XGJ-LG7IN 512GB RAM 16GB SSD'), true);
  assert.equal(
    conflictingConfiguration(laptop, 'Samsung NP750XGJ-LG7IN i5 1355U 16GB RAM 512GB SSD'),
    true,
  );
  assert.equal(
    conflictingConfiguration(laptop, 'Samsung NP750XGJ-LG9IN i5 1335U 16GB RAM 512GB SSD'),
    true,
  );
  assert.equal(
    conflictingConfiguration(laptop, 'Samsung NP750XGJ-LG7IN i5 1335U 16GB RAM 512GB SSD'),
    false,
  );
});
test('S-series alternatives do not include budget F/M/A-series phones or distant generations', () => {
  assert.equal(closeAlternative(phone, 'Samsung Galaxy F04 Smartphone'), false);
  assert.equal(closeAlternative(phone, 'Samsung Galaxy M17 Smartphone'), false);
  assert.equal(closeAlternative(phone, 'Samsung Galaxy S20 Smartphone'), false);
  assert.equal(closeAlternative(phone, 'Samsung Galaxy S25 Smartphone'), true);
  assert.equal(closeAlternative(phone, 'Samsung Galaxy S25 Ultra Smartphone'), false);
});
test('provider integration excludes instalment prices, wrong variants and out-of-stock listings', async () => {
  const base = {
    title: 'Samsung S24 128GB Black New',
    source: 'Store',
    price: '₹54,999',
    extracted_price: 54999,
    link: 'https://example.com/s24',
  };
  const search = serpShopping(
    'test-key',
    async () =>
      new Response(
        JSON.stringify({
          shopping_results: [
            base,
            { ...base, price: '₹2,999/month', extracted_price: 2999 },
            { ...base, title: 'Samsung S24 256GB Black New' },
            { ...base, title: 'Samsung S24 128GB Black Used' },
            { ...base, availability: 'Out of stock' },
            { ...base, price: '₹54,999', extracted_price: 549.99 },
            { ...base, price: '₹54,999 - ₹65,999' },
            {
              ...base,
              title: 'Samsung S24 128GB Black',
              source: 'Unknown condition',
              link: 'https://example.com/unknown',
            },
          ],
        }),
      ),
  );
  const result = await search(phone, new AbortController().signal);
  assert.equal(result.offers.length, 2);
  assert.equal(result.offers.filter((o) => o.comparable).length, 1);
  assert.equal(result.offers.find((o) => o.comparable)?.condition, 'New');
  assert.equal(result.offers.find((o) => !o.comparable)?.condition, 'Not specified');
  assert.ok(result.offers.every((o) => o.checkedAt === result.checkedAt));
});
