# SnapCompare API

Express 5 + TypeScript + Firebase Admin + MongoDB. The backend connects account saves, Gemini screenshot recognition, SerpApi shopping search and recorded listing-price history. Prices are observed during product checks; no background scheduler or past-price provider is configured.

## Recorded price history

Successful exact-product checks record title-matched model listings in MongoDB's `price_observations` collection. A model is required. Possible matches, alternative-product searches, demo prices and client-supplied prices are never recorded. The product key includes the normalized model, brand, variant, category and sorted specifications. Each listing has its own series; different configurations stay separate.

`POST /api/products/history` accepts the same product metadata as price search, without `similar: true`, and returns `{ "observations": [...] }`. No shopping credits are consumed by reading history. Offers responses also include the updated observations, or a separate `historyError` if storage is unavailable; current prices remain usable when MongoDB fails. History connections retry after a connection failure.

An observation is unique by product, listing and the original search-check timestamp, so rereading a cached response does not invent a new time point. The chart uses actual timestamps for 7D/30D/90D/All ranges and plots each listing separately. One observation is one dot, not a trend. The table shows the latest 20 observations; the API returns up to 500 and the chart displays up to eight listing series. Documents expire after 365 days using a TTL index. No historical data is invented or backfilled.

Similar-product mode now supports mobiles, laptops, headphones and identifiable home-appliance types, in addition to supported fashion and shoes. Electronics alternatives remain within the selected category and brand when provided, exclude the original model and common accessories, and always carry `match: "alternative"`. They are not ranked AI recommendations, exact-product prices or history observations.

## SerpApi price search

Copy your private key from [SerpApi](https://serpapi.com/manage-api-key) into the root ignored `.env` file as `SERPAPI_API_KEY`. Stop and restart `npm run api:dev` after changing it. The key stays on the backend. Never use the Gemini key for this setting.

`POST /api/products/offers` accepts the confirmed product's `name`, `brand`, `model`, `variant`, `category` and `specs`; no image, account token or price data is sent. This guest-accessible endpoint uses the [Google Shopping API](https://serpapi.com/google-shopping-api) with India (`gl=in`) and English results. It filters by the supplied product details, skips common accessories/condition/model-tier mismatches, rejects non-INR prices and unsafe links, sorts prices and returns up to 12 listings. Matching uses title text, not a guarantee of identical products: users must verify the actual seller page. Visit site opens only a product-specific URL. Missing direct URLs are resolved before navigation; Google, search and retailer homepages are never fallbacks.

Responses contain `offers`, `currency: "INR"`, and an ISO `checkedAt` timestamp. Listings display in Product Insights after confirmation or reopening a custom product. Demo products remain illustrative and do not consume searches. Loading, empty, timeout, quota and setup errors are distinct, with an explicit retry. Closing/switching products aborts requests and ignores stale responses. Refresh uses the same cache and may return the previous timestamp.

Matched results are cached in memory for 15 minutes (at most 200 entries). The provider's listings are also saved for six hours in the `shopping_searches` collection, keyed by a hash of the search text, so restarts and different wordings of the same search do not use another search. Prices can therefore be up to six hours old; each listing shows when it was checked. If MongoDB is unavailable, searches still work without the saved copy. Identical simultaneous searches share one provider call. At most four provider calls run at once; up to 20 more wait their turn. The API limits guests to 10 price requests per IP per minute. The provider deadline is 20 seconds. Shared limits/cache and deployment quotas are needed for a public multi-instance service. Live offers stay separate from saved account metadata; eligible prices are recorded separately as described above.

## Gemini screenshot recognition

Create an API key in [Google AI Studio](https://aistudio.google.com/apikey) and add it locally to the ignored root `.env` file as `GEMINI_API_KEY`. Keep `GEMINI_MODEL=gemini-flash-lite-latest`, or select a compatible image-capable Gemini model available to your project. Stop the API with Ctrl+C and run `npm run api:dev` again after changing `.env`; a watched source restart does not reload the parent process environment. Never put the Gemini key in Angular configuration or chat.

`POST /api/products/recognize` accepts JSON `{ "mimeType": "image/png", "data": "<base64 image bytes>" }`. JPG, PNG and WebP files up to 10MB are accepted; format signatures, canonical base64 and request size are checked. Corrupt images can also be rejected by the provider. Arbitrary remote image URLs are not accepted. The endpoint works for guests and does not require MongoDB.

The response has `status` (`identified`, `partial` or `unidentified`), `name`, `brand`, `model`, `variant`, `category`, and `specs` (label/value pairs). Suggestions always go through the editable confirmation dialog. An unidentified product and missing key/quota/network/timeout failures allow manual entry. Recognition never generates offers, prices or price history.

Images are sent to Google Gemini when a user chooses or drops an image; this is disclosed beside the upload control. The app does not log or persist images or raw provider output. Recognition uses the stateless `generateContent` endpoint without creating stored interactions; Google's service terms and data-use policies still apply. No Firebase credentials or MongoDB URI are sent to Gemini. See Google's [image understanding](https://aistudio.google.com/docs/image-understanding) and [structured output](https://aistudio.google.com/docs/structured-output) documentation.

Recognition has a 30-second provider deadline, 5 requests per minute per IP and at most two provider calls at once per API process. Limits are in memory: a public multi-instance deployment needs a shared limiter, correct trusted-proxy settings and provider quota/budget controls. Cancelling or replacing an upload aborts the request and ignores late responses; provider processing may already have started.

## Run locally

Dependencies are installed from the repository root. Create `.env` from `.env.example` if it does not already exist, then set `MONGODB_URI`. Never put the URI in Angular source or commit it.

Use two terminals in the repository root:

```powershell
npm run api:dev
```

```powershell
npm start
```

Open **http://localhost:4200**. Angular proxies `/api/**` to **http://127.0.0.1:3000** using `proxy.conf.json`. Restart an already-running Angular dev server after adding the proxy configuration. Firebase already authorizes `localhost` for this app.

The server starts without a database URI so its setup and health can be inspected. It does **not** pretend data is saved: readiness and authenticated database operations return 503 until MongoDB is configured. There is no in-memory or local-file fallback in production code.

## Set up MongoDB Atlas

1. Create an Atlas account/project and choose the **Free / M0** cluster option, in an available region near your users. [Atlas instructions](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/).
2. Create a database user with `readWrite` access to the `snapcompare` database. Keep its password separate from your Atlas account password.
3. Add your current development IP to the project's IP access list. When deploying, authorize the backend's outbound IP/network; browsers do not connect to MongoDB directly. [IP access-list instructions](https://www.mongodb.com/docs/atlas/security/ip-access-list/).
4. Choose **Connect → Drivers → Node.js**, copy the `mongodb+srv://...` URI into the ignored root `.env` file as `MONGODB_URI`, and replace its placeholders locally. Percent-encode special characters in the database username/password.
5. Keep `MONGODB_DATABASE=snapcompare`. Restart `npm run api:dev` after updating `.env`.
6. Check `http://127.0.0.1:3000/api/ready`. It returns `{"status":"ready"}` only after a successful MongoDB ping.

No Atlas cluster or database credentials have been created by this implementation. Until the URI is supplied, real cross-device persistence is not connected.

## Authentication

Every saved-product endpoint requires a Firebase ID token:

```text
Authorization: Bearer <Firebase ID token>
```

The Firebase Admin SDK checks the signature, issuer, project audience and expiry against `snapcompare-anusha-261112`. The API derives ownership only from the token's `uid`; it never accepts a client-supplied owner ID. Merely decoding a JWT or trusting the Angular route guard is not sufficient.

Basic signed-token verification uses Google's public certificates and an explicit project ID, so it does not require downloading a private service-account key. With `FIREBASE_CHECK_REVOKED_TOKENS=false` (the default), already-issued tokens can remain valid until expiry after a user is disabled or tokens are revoked. To check revocation/disabled-user status on each request, configure server-side Application Default Credentials and set `FIREBASE_CHECK_REVOKED_TOKENS=true`. `GOOGLE_APPLICATION_CREDENTIALS` can point to a protected service-account file outside source; never put its contents in Angular, logs or Git. Prefer platform-managed credentials when deploying to Google Cloud. [Firebase token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens).

The runtime rejects `FIREBASE_AUTH_EMULATOR_HOST` to prevent accidentally deploying with signature checking disabled. Test-only injected verifiers exist in the test harness, not as an HTTP/configuration bypass.

## Endpoints

| Method | Path                         | Behavior                                                                   |
| ------ | ---------------------------- | -------------------------------------------------------------------------- |
| GET    | `/api/health`                | Public process liveness; independent of MongoDB                            |
| GET    | `/api/ready`                 | Public database readiness; 503 when unavailable                            |
| GET    | `/api/saved-products`        | List only the authenticated user's saved products                          |
| PUT    | `/api/saved-products/:id`    | Add/update product metadata; body ID must match URL                        |
| DELETE | `/api/saved-products/:id`    | Idempotently remove only from that user's list                             |
| POST   | `/api/saved-products/import` | Atomically import 1–30 unique guest items; preserve existing account items |

Write requests require `application/json`. A product body has these fields:

```json
{
  "id": "my-product-id",
  "name": "My laptop",
  "brand": "Example",
  "model": "Model ABC",
  "variant": "Silver",
  "category": "Laptops",
  "specs": [{ "label": "RAM", "value": "16GB" }],
  "demo": false
}
```

Imports use `{ "products": [ /* metadata objects */ ] }`. Unknown fields, arbitrary owner IDs, images, prices, AI analysis and client price history are rejected. Known illustrative examples are rebuilt from the canonical example catalog, with their example labels intact. User-supplied wishlist metadata is never treated as observed market data.

## Data and concurrency

The `wishlists` collection has one document per Firebase UID (`_id`, `items`, `updatedAt`); MongoDB's built-in unique `_id` index provides account uniqueness. Each item contains product metadata and a server timestamp. No screenshot, Firebase password, token or email address is stored in the wishlist.

Account lists are capped at 100 products; guest lists at 30. MongoDB updates atomically enforce account limits on a single document, including concurrent saves/imports. Imports deduplicate by product ID, preserve existing account versions and are safe to retry. All user-controlled strings in update expressions use `$literal`.

The frontend separates guest storage from account data. Sign-out/account switches immediately hide the old account list and abort old requests; late responses cannot populate the next account's UI. Import is explicitly initiated by the user, and device saves are removed only after the server confirms the import. Failed saves/deletes do not update the UI as though they succeeded. Refresh the Saved page to fetch changes made on another device; this implementation does not use real-time subscriptions.

## Checks

```powershell
npm run api:build
npm run api:test
npm test -- --watch=false
npm run build
```

Backend tests exercise real Express HTTP requests with a test repository and token verifier. They cover ownership boundaries, invalid tokens, schema validation, CORS, body limits, imports, safe errors and rate limits. Frontend tests cover token attachment, metadata-only requests, failed imports, double clicks and account-switch races.

The live MongoDB test is **skipped** unless `MONGODB_TEST_URI` is configured in `.env` or the environment. Use a dedicated test connection with permission to create/drop databases named `snapcompare_test_*`. The test creates a random database with that prefix, exercises actual atomic writes and cleans up only that database. It never uses `MONGODB_URI` or the application database. It requires a running MongoDB instance; Docker is not required by the app.

## Production deployment notes

With `NODE_ENV=production`, the API also serves the compiled Angular site from `dist/ProductCompare/browser`, so one service hosts everything. `render.yaml` configures this for Render: create a Blueprint from the repository and enter `MONGODB_URI`, `GEMINI_API_KEY` and `SERPAPI_API_KEY` when prompted. Render's own address is allowed automatically; add a custom domain with `CORS_ORIGINS=https://your-domain`. Afterwards, add the Render hostname to Firebase's authorized domains and Render's outbound IP ranges to the Atlas access list.

`GEMINI_DAILY_LIMIT` and `SERPAPI_DAILY_LIMIT` cap provider calls for the whole site per UTC day. Counts are stored in the `provider_usage` collection; if MongoDB is unreachable, each process enforces the cap in memory. One visitor action can use more than one SerpApi search.

CORS origins are explicit; CORS itself is not authorization. Authentication responses are `no-store`. Helmet, 128KB JSON limits and a process-local IP rate limit are enabled. The server does not blindly trust proxy headers. Behind a proxy, set `CLIENT_IP_HEADER` to a header that the proxy always overwrites (`cf-connecting-ip` on Render) so rate limits apply per visitor; for multiple API replicas, use a shared rate-limit store. Database connection pooling and server timeouts are bounded. Error responses/logs do not include URIs, tokens or raw database errors.

Existing dependency audit findings still need review before public production release.

Laptop titles: searches omit marketing phrases and deduplicate terms. Listings with matching processor evidence but no exact SKU are returned with `match: "possible"`, shown with a verification warning and excluded from best-price and savings calculations. Explicit conflicting memory/storage capacities are rejected. `match: "model"` means the title passed model/detail matching, not independent seller verification.

Fashion similarity uses a separate similar: true request. Supported-category alternatives load automatically into a horizontal carousel, without replacing the original offers. Alternative results have match: "alternative" and never contribute to original-product best price, savings or history.

## Price comparison accuracy policy

Listing titles are matched using full model boundaries, explicit configuration roles and condition. Conflicting storage/RAM, colors, model tiers (including +/Plus), selected sizes, laptop processors, appliance capacities and stated conditions are rejected rather than falling back to a possible match. Phone listings must show storage evidence. Instalment, starting and ranged prices, printed/numeric price disagreements and known out-of-stock offers are excluded. Missing details never become assumed facts.

Offers include match (model, possible or alternative), comparable, condition, configuration, matchReason and checkedAt. Only explicitly comparable model listings contribute to price summaries, best-offer badges or new history observations. Unknown conditions are not assumed new; comparisons also require selected core configuration details. Listed item prices can exclude delivery and taxes and still require confirmation on the seller page. Unverified results are collapsed separately in the UI.

Alternatives are always separate and never contribute to price comparisons. Galaxy S-series alternatives exclude F/M/A-series phones and distant generations; nearby iPhone generations and headphones/laptop subtype constraints are also applied where those details are supplied. This is rule-based filtering, not independent verification of merchant claims.

History keys now use accuracy policy 2 and include requested condition; older, less strictly matched observations stay stored but are not mixed with new-policy charts.

## Listing images and direct retailer navigation

Each offer uses its own provider thumbnail (HTTPS only), displayed with an accessible placeholder if missing or broken. The uploaded image is not reused as the image of a different listing.

Visit site opens a validated product URL immediately when provided. Otherwise GET /api/products/retailer-link/:id resolves the provider page token through the Google Immersive Product API and redirects only to the matching retailer, product title and INR price. This on-demand lookup may consume an extra SerpApi search; successful resolution is cached. Signed, expiring tokens survive API restarts without exposing API credentials. Tokens expire after 15 minutes and become invalid when the SerpApi key changes. Unknown/unsafe/Google-only links are rejected, not substituted with another product or seller.

The visit endpoint accepts no arbitrary URL or provider token from clients, permits at most two concurrent resolutions and rate-limits requests. Matching can fail if Google groups a different neckline, size or seller price under a product page. No retailer homepage fallback is shown. Missing product links are reported inline, and the pending tab closes on failure. The progressive GET /api/products/visit/:id route also redirects only to a product-specific URL. Product images and seller details follow the SerpApi Google Shopping and Google Immersive Product API contracts: https://serpapi.com/google-shopping-api and https://serpapi.com/google-immersive-product-api .

## Automatic similar products and original-brand candidates

Uploading prepares the image without opening a popup. Compare prices is available as soon as the image is read, independently of Gemini. Clicking it opens the existing Insights dialog and starts image search. Each visual candidate has Select this product and View listing actions. Selecting a candidate starts price comparison using its title; guessed brand, model, variant and specifications from the photo are cleared. Selection does not verify the original article. An inline form supports manual comparison details. Price requests wait until selection or explicit detail confirmation. Image results stay in place while candidates are changed. The visual-search request contains image and optional query metadata; photo-only requests do not require confirmation. POST /api/products/visual-search accepts a validated JPG/PNG/WebP image up to 500,000 bytes; the browser resizes uploads to fit this provider limit. The server uploads binary multipart data to SerpApi /image, then requests Google Lens visual_matches using the resulting image_id and the existing SERPAPI_API_KEY. No public image hosting or extra credentials are needed. Images are sent to SerpApi and Google, as disclosed beside the action; SnapCompare does not persist them. Provider retention policies apply. Requests have bounded size, rate, concurrency and time limits.

Visual candidates are displayed in their own horizontal list with source-page links. They are not verified exact products, do not supply comparison/history prices and never become a verified match merely because Google returned them. Empty/error results remain explicit. Generic pages can still occur; users must check the retailer page and article code. API reference: https://serpapi.com/google-lens-upload-an-image and https://serpapi.com/google-lens-api .

Confirmed non-demo products in supported categories load two independent searches: exact/brand offers, and similar products once that section is scrolled into view. Each has separate loading, failure, retry and cancellation state. Results are cached on the server as described above. This uses up to two searches per uncached product, so account for the free plan allowance. The carousel is always visible without an expansion click and supports touch, keyboard focus and horizontal arrow controls. It never replaces the original comparison results.

Fashion photos without an article code may display officialBrand: true listings when the provider source equals the selected brand (including India/official suffixes), the clothing type agrees, and there are no explicit configuration conflicts. They are labelled Original-brand listings with an exact-article warning, have match: "possible" and comparable: false, and are excluded from savings and history. These are observed brand-listing prices, never an invented original-item price. Zara India links open the official Zara India site.

## Retailer listing history

Image-search prices are recorded on the server directly from provider results. The browser never submits an observation price. Listing histories use an identity separate from model-matched histories: exact retailer product URL (including variant query parameters) plus the complete normalized provider listing title. Different retailers, titles and explicit variants remain separate. Cached timestamps deduplicate observations. Foreign currencies, ranges, instalments and unavailable prices are excluded before recording.

POST /api/products/history accepts optional listingUrl and selectedTitle metadata to read a listing history without a model code. The image Insights flow reads this history independently of confirmation and the additional Shopping search. The chart starts with one observation; there is no imported historical data or background scheduler. Subsequent photo checks append observations when provider prices are supplied. Retailer default variants may change when a listing omits variant details; observations describe the quoted listing price rather than proving an exact configuration.

## Optional Google Product historical prices

Price history includes an explicit Check Google history action. POST /api/products/imported-history uses the existing SERPAPI_API_KEY, searches Google Shopping for a matching product identifier, then calls engine=google_product. At most two provider searches are made per uncached lookup. Results are cached for one hour (up to 200 query entries), concurrency is one and the endpoint is limited to three requests per minute. There is no automatic import on every popup open.

The importer accepts only INR histories and explicit dated positive numeric observations, rejecting future dates and product/configuration conflicts. Matching requires the selected model and requested details, or an exact retailer URL and listing-title match in Google's stores when no model is available. Google history may aggregate offers within a product catalog; the UI preserves that qualification. Availability for Indian products varies.

Imported observations are shown in a separate Google product history chart, never inserted as SnapCompare's own observed prices. Empty/error responses preserve the recorded listing-history chart. See https://serpapi.com/google-product-api .
