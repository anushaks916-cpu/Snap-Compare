import { categoryFromTitle, explicitProductDetails } from '../../src/app/models/product-category.js';
import { relatedImageListing } from '../../src/app/models/image-product-match.js';
import { hydrateProduct } from '../src/saved-products.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  matchesProduct,
  possibleProduct,
  similarFashion,
  similarProduct,
  serpShopping,
  officialBrandListing,
  compatibleVisualFashion,
  selectedListingCandidate,
} from '../src/shopping.js';
import { createApp } from '../src/app.js';
import { serpVisualSearch, imageListingPrice } from '../src/visual-search.js';
import { retailProductCandidate } from '../src/product-pages.js';
import type { SavedProductsRepository } from '../src/saved-products.js';
import type { ShoppingQuery } from '../../src/app/models/shopping.js';

const query: ShoppingQuery = {
  name: 'Samsung Galaxy S24',
  brand: 'Samsung',
  model: 'S24',
  variant: '128GB',
  category: 'Mobiles',
  specs: [],
};
const listing = {
  title: 'Samsung Galaxy S24 128 GB',
  source: 'Store A',
  price: '₹54,999',
  extracted_price: 54999,
  link: 'https://example.com/s24',
};
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('image listing prices retain only explicit consistent INR amounts', () => {
  const checkedAt = '2026-11-13T10:00:00Z';
  const valid = { price: { value: '₹1,299', extracted_value: 1299, currency: '₹' }, in_stock: true };
  assert.deepEqual(imageListingPrice(valid, checkedAt), { amount: 1299, currency: 'INR', checkedAt });
  for (const row of [
    { ...valid, in_stock: false },
    { price: { value: '$19.99', extracted_value: 19.99, currency: '$' } },
    { price: { value: '₹1,299', extracted_value: 999, currency: 'INR' } },
    { price: { value: 'From ₹999', extracted_value: 999, currency: 'INR' } },
    { price: { value: '₹999 per month', extracted_value: 999, currency: 'INR' } },
    { price: { value: '₹999–₹1299', extracted_value: 999, currency: 'INR' } },
    { price: { value: '₹0', extracted_value: 0, currency: 'INR' } },
    {},
  ]) assert.equal(imageListingPrice(row, checkedAt), undefined);
});

test('selected clothing titles tolerate wording differences but never become verified model matches', async () => {
  const selected: ShoppingQuery = {
    name: "Women's Red Oversized cotton T-shirt", brand: '', model: '', variant: '',
    category: 'Fashion & Accessories', specs: [], selectedTitle: "Women's Red Oversized cotton T-shirt | H&M IN",
  };
  assert.equal(selectedListingCandidate(selected, 'Oversized cotton T-shirt for women'), true);
  assert.equal(selectedListingCandidate(selected, 'Blue oversized cotton T-shirt'), false);
  assert.equal(selectedListingCandidate(selected, 'Red cotton trousers'), false);
  assert.equal(selectedListingCandidate({ ...selected, selectedTitle: undefined }, 'Oversized cotton T-shirt'), false);
  const result = await serpShopping('key', async () => response({ shopping_results: [{
    ...listing, title: 'Oversized cotton T-shirt for women', link: 'https://shop.example/products/tee', source: 'Store',
  }] }))(selected, new AbortController().signal);
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].match, 'possible');
  assert.equal(result.offers[0].comparable, false);
});

test('visual candidates require product pages and exclude social content, people and articles', () => {
  for (const url of [
    'https://www.myntra.com/sweatshirts/brand/navy-hoodie/123456/buy',
    'https://www.zara.com/in/en/plain-t-shirt-p01716701.html',
    'https://www2.hm.com/en_in/productpage.1343326001.html',
    'https://store.example/products/navy-hoodie',
    'https://store.example/collections/hoodies/products/navy-hoodie',
  ]) assert.ok(retailProductCandidate(url, 'Navy hoodie'), url);
  for (const url of [
    'https://www.instagram.com/p/ABC123/',
    'https://www.pinterest.co.uk/pin/123456/',
    'https://m.facebook.com/products/1234',
    'https://youtu.be/abc',
    'https://www.threads.net/@person/post/123',
    'https://www.linkedin.com/in/person',
    'https://www.imdb.com/name/nm1234/',
    'https://store.example/blog/navy-hoodie',
    'https://store.example/people/john-smith',
    'https://store.example/john-smith',
    'https://store.example/collections/hoodies',
    'https://172.20.1.2/products/hoodie',
  ]) assert.equal(retailProductCandidate(url, 'Navy hoodie'), undefined, url);
  assert.equal(retailProductCandidate('https://store.example/products/john-smith', 'John Smith biography'), undefined);
  assert.ok(retailProductCandidate('https://store.example/products/hoodie', 'Men wearing navy hoodie'));
});

test('photo search uploads binary then queries Lens and keeps safe deduplicated candidates separate from verified offers', async () => {
  let calls = 0;
  const search = serpVisualSearch('private-key', async (url, init) => {
    calls++;
    if (calls === 1) {
      assert.equal(String(url), 'https://serpapi.com/image');
      assert.equal(init?.method, 'POST');
      assert.ok(init?.body instanceof FormData);
      assert.ok(init.body.get('image') instanceof Blob);
      return response({ image_id: 'uploaded-image' });
    }
    const params = new URL(String(url)).searchParams;
    assert.equal(params.get('engine'), 'google_lens');
    assert.equal(params.get('type'), 'visual_matches');
    assert.equal(params.get('image_id'), 'uploaded-image');
    return response({ visual_matches: [
      { title: 'Navy hoodie', source: 'Store', link: 'https://example.com/products/hoodie', thumbnail: 'https://example.com/hoodie.jpg' },
      { title: 'Duplicate', link: 'https://example.com/products/hoodie' },
      { title: 'Unsafe', link: 'http://127.0.0.1/private' },
      { title: 'Search', link: 'https://www.google.com/search?q=hoodie' },
      { title: 'Discussion', link: 'https://www.reddit.com/r/fashion/comments/123' },
    ] });
  });
  const candidates = await search({ mimeType: 'image/jpeg', data: Buffer.from([255, 216, 255, 0]).toString('base64') }, new AbortController().signal);
  assert.equal(calls, 2);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, 'Navy hoodie');
  assert.equal('price' in candidates[0], false);
  assert.equal('comparable' in candidates[0], false);
});

test('visual search rejects oversized photos and upload failures before searching', async () => {
  let calls = 0;
  const search = serpVisualSearch('key', async () => { calls++; return response({}, 403); });
  const bytes = Buffer.alloc(500_001);
  bytes.set([255, 216, 255]);
  await assert.rejects(search({ mimeType: 'image/jpeg', data: bytes.toString('base64') }, new AbortController().signal), { code: 'VISUAL_IMAGE_TOO_LARGE' });
  assert.equal(calls, 0);
  await assert.rejects(search({ mimeType: 'image/jpeg', data: Buffer.from([255, 216, 255]).toString('base64') }, new AbortController().signal), { code: 'VISUAL_UPLOAD_FAILED' });
  assert.equal(calls, 1);
});

test('image search returns all valid provider matches beyond the first 12', async () => {
  let calls = 0;
  const search = serpVisualSearch('key', async () => ++calls === 1 ? response({ image_id: 'image' }) : response({ visual_matches: Array.from({ length: 35 }, (_, index) => ({ title: `Hoodie ${index}`, source: 'Store', link: `https://example.com/products/hoodie-${index}` })) }));
  const candidates = await search({ mimeType: 'image/jpeg', data: '/9j/' }, new AbortController().signal);
  assert.equal(candidates.length, 35);
});

test('SerpApi search uses India, filters mismatches/currencies/unsafe links, sorts and caches results', async () => {
  let calls = 0;
  const search = serpShopping('test-private-key', async (url) => {
    calls++;
    const target = new URL(String(url));
    assert.equal(target.origin, 'https://serpapi.com');
    assert.equal(target.searchParams.get('engine'), 'google_shopping');
    assert.equal(target.searchParams.get('gl'), 'in');
    assert.equal(target.searchParams.get('api_key'), 'test-private-key');
    assert.match(target.searchParams.get('q')!, /128GB/);
    return response({
      shopping_results: [
        listing,
        {
          ...listing,
          source: 'Store B',
          extracted_price: 52999,
          price: '₹52,999',
          product_link: 'https://www.google.com/shopping/product/123',
          link: undefined,
        },
        { ...listing, title: 'Samsung Galaxy S24 256GB' },
        { ...listing, title: 'Samsung Galaxy S24 Ultra 128GB' },
        { ...listing, title: 'Samsung Galaxy S24 case 128GB' },
        { ...listing, title: 'Samsung Galaxy S24 128GB Refurbished' },
        { ...listing, price: '$549.99' },
        { ...listing, link: 'javascript:alert(1)' },
        { ...listing, link: 'https://127.0.0.1/private' },
      ],
    });
  });
  const result = await search(query, new AbortController().signal);
  assert.equal(result.currency, 'INR');
  assert.equal(result.offers.length, 2);
  assert.equal(result.offers[0].price, 52999);
  assert.equal(result.offers[0].linkType, 'shopping');
  assert.equal(result.offers[1].linkType, 'retailer');
  assert.ok(Date.parse(result.checkedAt));
  assert.equal(JSON.stringify(result).includes('test-private-key'), false);
  assert.deepEqual(await search(query, new AbortController().signal), result);
  assert.equal(calls, 1);
});
test('matching requires brand/model/variant and selected specifications', () => {
  assert.equal(matchesProduct(query, 'Samsung Galaxy S24 128GB'), true);
  assert.equal(matchesProduct(query, 'Samsung Galaxy S24 Plus 128GB'), false);
  assert.equal(matchesProduct(query, 'Samsung Galaxy S23 128GB'), false);
  assert.equal(
    matchesProduct({ ...query, specs: [{ label: 'Color', value: 'Black' }] }, listing.title),
    false,
  );
  const headphones: ShoppingQuery = {
    name: 'Sony WH-1000XM5',
    brand: 'Sony',
    model: 'WH-1000XM5',
    variant: '',
    category: 'Headphones',
    specs: [],
  };
  assert.equal(
    matchesProduct(headphones, 'Sony WF-1000XM5 Wireless Noise Cancelling Earbuds White'),
    false,
  );
  assert.equal(matchesProduct(headphones, 'Sony WH1000XM5 Wireless Headphones'), true);
});
test('long Galaxy Book4 descriptions do not require marketing text in listing titles', async () => {
  const laptop: ShoppingQuery = {
    name: 'Samsung Galaxy Book4 15.6 Full HD Screen | Intel Core i5 1335U Processor | 16GB RAM | 512GB SSD',
    brand: 'Samsung',
    model: 'NP750XGJ-LG7IN',
    variant: 'Grey',
    category: 'Laptops',
    specs: [
      { label: 'RAM', value: '16GB' },
      { label: 'Storage', value: '512GB' },
    ],
  };
  assert.equal(matchesProduct(laptop, 'Samsung NP750XGJ-LG7IN Grey 16GB 512GB'), true);
  const translated = 'Samsung गैलेक्सी बुक 4 ग्रे 16 जीबी रैम 512 जीबी एसएसडी Intel i5 1335U';
  assert.equal(possibleProduct(laptop, translated), true);
  assert.equal(possibleProduct({ ...laptop, brand: '', model: '' }, translated), true);
  assert.equal(possibleProduct(laptop, 'Samsung Galaxy Book4 i5 1335U 8GB RAM 256GB SSD'), false);
  assert.equal(possibleProduct(laptop, 'Samsung Galaxy Book4 Core 5 120U 16GB 2TB'), false);
  const result = await serpShopping('test-key', async () =>
    response({ shopping_results: [{ ...listing, title: translated, source: 'amazon.in' }] }),
  )(laptop, new AbortController().signal);
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].match, 'possible');
});

test('hoodies preserve color blocking and exclude ordinary sweatshirts', () => {
  const hoodie: ShoppingQuery = {
    name: 'Navy light blue color-block hooded sweatshirt',
    brand: '', model: '', variant: '', category: 'Fashion & Accessories',
    specs: [{ label: 'Color', value: 'Navy and light blue' }], similar: true,
  };
  assert.equal(similarFashion(hoodie, 'Navy contrast sleeve hoodie'), true);
  assert.equal(similarFashion(hoodie, 'Blue colourblock hooded sweatshirt'), true);
  assert.equal(similarFashion(hoodie, 'Navy solid hoodie'), false);
  assert.equal(similarFashion(hoodie, 'Navy color block sweatshirt'), false);
  assert.equal(similarFashion(hoodie, 'Red color block hoodie'), false);
  assert.equal(similarFashion(hoodie, 'Navy color block T-shirt'), false);
  assert.equal(compatibleVisualFashion(hoodie, 'Men contrast hooded sweatshirt'), true);
  assert.equal(compatibleVisualFashion(hoodie, 'Navy hoodie'), true);
  assert.equal(compatibleVisualFashion(hoodie, 'Style 1234'), true);
  assert.equal(compatibleVisualFashion(hoodie, 'Red hoodie'), false);
  assert.equal(compatibleVisualFashion(hoodie, 'Navy T-shirt'), false);
  assert.equal(similarFashion({ ...hoodie, name: 'Plain red T-shirt', specs: [] }, 'Red graphic printed T-shirt'), false);
});

test('similar sweaters support jumper and pullover listings without matching other garments', () => {
  const sweater: ShoppingQuery = {
    name: 'Burgundy crew-neck knitted sweater',
    brand: '', model: '', variant: '', category: 'Fashion & Accessories',
    specs: [{ label: 'Color', value: 'Burgundy' }], similar: true,
  };
  assert.equal(similarFashion(sweater, 'Burgundy knitted sweater'), true);
  assert.equal(similarFashion(sweater, 'Maroon crew neck jumper'), true);
  assert.equal(similarFashion(sweater, 'Red knitted pullover'), true);
  assert.equal(similarFashion(sweater, 'Blue knitted sweater'), false);
  assert.equal(similarFashion(sweater, 'Burgundy hoodie'), false);
  assert.equal(similarFashion(sweater, 'Burgundy T-shirt'), false);
  assert.equal(similarFashion(sweater, 'Burgundy sweater sewing pattern'), false);
});

test('similar clothing requires opt-in and does not claim an exact product match', async () => {
  const shirt: ShoppingQuery = {
    name: 'Prime State Red V-neck Jersey T-shirt',
    brand: '',
    model: '',
    variant: '',
    category: 'Fashion & Accessories',
    specs: [{ label: 'Color', value: 'Red' }],
    similar: true,
  };
  assert.equal(similarFashion(shirt, 'Red V-neck Jersey T-shirt'), true);
  assert.equal(similarFashion(shirt, 'Blue V-neck Jersey T-shirt'), false);
  assert.equal(similarFashion(shirt, 'Red running shoes'), false);
  assert.equal(similarFashion(shirt, 'Red T-shirt sewing pattern'), false);
  let called = '';
  const result = await serpShopping('test-key', async (url) => {
    called = new URL(String(url)).searchParams.get('q')!;
    return response({
      shopping_results: [
        { ...listing, title: 'Red V-neck Jersey T-shirt', source: 'Different brand' },
      ],
    });
  })(shirt, new AbortController().signal);
  assert.equal(called, 'red v neck jersey t shirt');
  assert.equal(result.offers[0].match, 'alternative');
  await assert.rejects(
    serpShopping('test-key')(
      { ...query, category: 'Other', similar: true },
      new AbortController().signal,
    ),
    { code: 'INVALID_SEARCH' },
  );
});

test('electronics alternatives keep category and brand, exclude the original model and accessories', async () => {
  assert.equal(similarProduct(query, 'Samsung Galaxy S25 Smartphone'), true);
  assert.equal(similarProduct(query, 'Samsung Galaxy S24 Smartphone'), false);
  assert.equal(similarProduct(query, 'Samsung Galaxy S25 Phone Case'), false);
  assert.equal(similarProduct(query, 'Samsung Galaxy Tab S10 Tablet'), false);
  assert.equal(similarProduct(query, 'Apple iPhone 16 Smartphone'), false);
  const result = await serpShopping('key', async (url) => {
    assert.equal(new URL(String(url)).searchParams.get('q'), 'Samsung Galaxy S smartphone');
    return response({ shopping_results: [{ ...listing, title: 'Samsung Galaxy S25 Smartphone' }] });
  })({ ...query, similar: true }, new AbortController().signal);
  assert.equal(result.offers[0].match, 'alternative');
});

test('official fashion-brand prices are shown as unconfirmed brand listings, never the original SKU price', async () => {
  const shirt: ShoppingQuery = {
    name: 'Zara Red T-Shirt',
    brand: 'Zara',
    model: '',
    variant: '',
    category: 'Fashion & Accessories',
    specs: [{ label: 'Color', value: 'Red' }],
  };
  assert.equal(
    officialBrandListing(shirt, 'ZARA India', 'Woman Zara Interlock Short Sleeve T-Shirt'),
    true,
  );
  assert.equal(officialBrandListing(shirt, 'Reseller', 'Zara Red T-Shirt'), false);
  assert.equal(officialBrandListing(shirt, 'ZARA India', 'Zara Blue T-Shirt'), false);
  assert.equal(
    officialBrandListing({ ...shirt, model: '12345' }, 'ZARA India', 'Zara Red T-Shirt'),
    false,
  );
  const result = await serpShopping('key', async () =>
    response({
      shopping_results: [
        { ...listing, title: 'Woman Zara Interlock Short Sleeve T-Shirt', source: 'ZARA India' },
      ],
    }),
  )(shirt, new AbortController().signal);
  assert.equal(result.offers[0].officialBrand, true);
  assert.equal(result.offers[0].match, 'possible');
  assert.equal(result.offers[0].comparable, false);
  assert.equal(result.offers[0].storeUrl, 'https://www.zara.com/in/');
});

test('empty results stay empty; configuration, quota, bad credentials and timeout errors stay distinct', async () => {
  assert.deepEqual(
    (
      await serpShopping('key', async () => response({ shopping_results: [] }))(
        query,
        new AbortController().signal,
      )
    ).offers,
    [],
  );
  await assert.rejects(serpShopping('')(query, new AbortController().signal), {
    code: 'SHOPPING_NOT_CONFIGURED',
  });
  for (const [status, code] of [
    [401, 'SHOPPING_KEY_REJECTED'],
    [403, 'SHOPPING_KEY_REJECTED'],
    [429, 'SHOPPING_QUOTA'],
    [500, 'SHOPPING_UNAVAILABLE'],
  ] as const)
    await assert.rejects(
      serpShopping('key', async () => response({ error: 'secret provider details' }, status))(
        query,
        new AbortController().signal,
      ),
      { code },
    );
  await assert.rejects(
    serpShopping('key', async () => response({ error: 'private provider details' }))(
      query,
      new AbortController().signal,
    ),
    { code: 'SHOPPING_UNAVAILABLE' },
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    serpShopping('key', async () => {
      throw new Error('aborted');
    })(query, controller.signal),
    { code: 'SHOPPING_TIMEOUT' },
  );
});
test('offer endpoint is public, validates metadata, and never accesses account data', async (t) => {
  const repository = new Proxy(
    {},
    {
      get: () => () => {
        throw new Error('No database access');
      },
    },
  ) as SavedProductsRepository;
  const app = createApp({
    repository,
    origins: ['http://localhost:4200'],
    verifyToken: async () => {
      throw new Error('No auth expected');
    },
    searchOffers: async () => ({
      offers: [],
      checkedAt: new Date().toISOString(),
      currency: 'INR',
    }),
    visualSearch: async (_image, _signal, details) => {
      assert.equal(details, undefined);
      return [{ title: 'Photo candidate', retailer: 'Store', url: 'https://example.com/product' }];
    },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/products/offers`;
  const send = (value: unknown) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    });
  assert.equal((await send(query)).status, 200);
  const visual = await fetch(url.replace('/offers', '/visual-search'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: { mimeType: 'image/jpeg', data: '/9j/' } }),
  });
  assert.equal(visual.status, 200);
  assert.equal((await visual.json()).candidates[0].title, 'Photo candidate');
  assert.equal((await send({ ...query, image: 'private-image' })).status, 400);
  assert.equal((await send({ ...query, name: '' })).status, 400);
  assert.equal(
    (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' }))
      .status,
    415,
  );
});


test('Haier long image titles retain their exact appliance SKU in price searches', async () => {
  const title = 'Haier 8 kg 5 Star Powered by AI-DBT with PuriSteam, 525mm Super Drum, Inverter Motor with In-Built Heater Fully Automatic Front Load Washer (HW80-IM12929C';
  const category = categoryFromTitle(title);
  assert.equal(category, 'Home Appliances');
  const details = explicitProductDetails(title, category);
  assert.equal(details.model, 'HW80-IM12929C');
  const product = hydrateProduct({ id: 'haier-washer', name: title.slice(0, 160), brand: 'Haier', variant: '', demo: false, category, ...details,
    selectedCandidate: { title, retailer: 'Store', url: 'https://store.example/products/washer' } });
  const candidate = { title: 'Haier HW80-IM12929C 8kg Front Load Washing Machine', retailer: 'Other', url: 'https://other.example/products/washer' };
  assert.equal(relatedImageListing(product, candidate), true);
  assert.equal(relatedImageListing(product, { ...candidate, title: candidate.title.replace('IM12929C', 'IM12929CS') }), false);
  assert.equal(relatedImageListing(product, { ...candidate, title: candidate.title.replace('8kg', '9kg') }), false);
  let search = '';
  const result = await serpShopping('test-key', async input => {
    search = new URL(String(input)).searchParams.get('q') || '';
    return response({ shopping_results: [
      { ...listing, title: 'Haier HW80-IM12929C 8kg Front Load Washing Machine', price: 'INR 35,990', extracted_price: 35990 },
    ] });
  })({ name: title.slice(0, 160), selectedTitle: title, category: 'Other', brand: '', model: '', variant: '', specs: [] }, new AbortController().signal);
  assert.match(search, /HW80-IM12929C/);
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].price, 35990);
});
