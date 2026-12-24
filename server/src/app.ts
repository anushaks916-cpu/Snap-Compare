import type { AccountHistoryRepository } from './account-history.js';
import express, { ErrorRequestHandler, Request, RequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ipKeyGenerator, rateLimit as createRateLimit, type Options } from 'express-rate-limit';
import { isIP } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { VisualSearch } from './visual-search.js';
import type { ImportHistory } from './imported-history.js';
import { requireUser, VerifyToken } from './auth.js';
import { ApiError } from './errors.js';
import { parseImage, Recognize } from './recognition.js';
import { shoppingSchema, SearchOffers } from './shopping.js';
import type { PriceHistoryRepository } from './price-history.js';
import { directRetailerUrl, ResolveRetailer } from './retailer-links.js';
import { productDestination } from '../../src/app/models/retailer-url.js';
import {
  hydrateProduct,
  importSchema,
  parseProduct,
  productIdSchema,
  SavedProductsRepository,
} from './saved-products.js';

export function createApp(options: {
  repository: SavedProductsRepository;
  accountHistory?: AccountHistoryRepository;
  verifyToken: VerifyToken;
  origins: string[];
  recognize?: Recognize;
  searchOffers?: SearchOffers;
  priceHistory?: PriceHistoryRepository;
  resolveRetailer?: ResolveRetailer;
  visualSearch?: VisualSearch;
  importHistory?: ImportHistory;
  /** Compiled Angular app, served for every non-API path. */
  website?: RequestHandler;
  /** Header set by the hosting proxy that holds the visitor's IP. Only set it behind that proxy. */
  clientIpHeader?: string;
}) {
  const app = express();
  const visitorKey = (req: Request) => {
    const forwarded = options.clientIpHeader && req.get(options.clientIpHeader)?.trim();
    return ipKeyGenerator(forwarded && isIP(forwarded) ? forwarded : req.ip || 'unknown');
  };
  const rateLimit = (limits: Partial<Options>) =>
    createRateLimit({ keyGenerator: visitorKey, ...limits });
  app.disable('x-powered-by');
  if (options.website) app.use(options.website);
  app.use(helmet());
  app.use((req, res, next) => {
    res.locals['requestId'] = randomUUID();
    res.setHeader('X-Request-Id', res.locals['requestId']);
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(
    cors({
      origin: (origin, callback) =>
        !origin || options.origins.includes(origin)
          ? callback(null, true)
          : callback(
              new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'This website origin is not allowed.'),
            ),
      methods: ['GET', 'PUT', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    }),
  );
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json({
          error: {
            code: 'RATE_LIMIT',
            message: 'Too many requests. Please try again in a minute.',
          },
        });
      },
    }),
  );
  app.get('/api/ready', async (_req, res) => {
    await options.repository.ready();
    res.json({ status: 'ready' });
  });
  app.post('/api/products/imported-history',
    rateLimit({ windowMs: 60_000, limit: 3, standardHeaders: 'draft-8', legacyHeaders: false }),
    express.json({ limit: '8kb', strict: true }),
    async (req, res) => {
      const parsed = shoppingSchema.safeParse(req.body);
      if (!parsed.success || parsed.data.similar) throw new ApiError(400, 'INVALID_SEARCH', 'Select a product to check its history.');
      if (!options.importHistory) throw new ApiError(503, 'HISTORY_IMPORT_UNAVAILABLE', 'Google history is not configured.');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      const disconnect = () => { if (!res.writableEnded) controller.abort(); };
      res.on('close', disconnect);
      try { res.json(await options.importHistory(parsed.data, controller.signal)); }
      finally { clearTimeout(timer); res.off('close', disconnect); }
    });
  let recognitionRequests = 0;
  let visualRequests = 0;
  app.post('/api/products/visual-search',
    rateLimit({ windowMs: 60_000, limit: 3, standardHeaders: 'draft-8', legacyHeaders: false }),
    express.json({ limit: '700kb', strict: true }),
    async (req, res) => {
      const image = parseImage(req.body?.image);
      const query = req.body?.query === undefined ? undefined : shoppingSchema.safeParse(req.body.query);
      if (query && !query.success) throw new ApiError(400, 'INVALID_SEARCH', 'Check the product details before searching by photo.');
      if (!options.visualSearch) throw new ApiError(503, 'VISUAL_NOT_CONFIGURED', 'Visual search is not configured.');
      if (visualRequests >= 2) throw new ApiError(503, 'VISUAL_BUSY', 'Visual search is busy. Please try again shortly.');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 40_000);
      const disconnect = () => { if (!res.writableEnded) controller.abort(); };
      res.on('close', disconnect);
      visualRequests++;
      try {
        const candidates = await options.visualSearch(image, controller.signal, query?.data);
        let historyError: string | undefined;
        if (options.priceHistory) {
          const writes = await Promise.allSettled(candidates.filter((candidate) => candidate.price).map((candidate) => options.priceHistory!.record({
            name: candidate.title.slice(0, 160), selectedTitle: candidate.title, listingUrl: candidate.url,
            brand: '', model: '', variant: '', category: 'Other', specs: [],
          }, {
            currency: 'INR', checkedAt: candidate.price!.checkedAt,
            offers: [{ title: candidate.title, retailer: candidate.retailer, url: candidate.url,
              price: candidate.price!.amount, delivery: 'Check retailer', match: 'possible', comparable: false, origin: 'image' }],
          })));
          if (writes.some((write) => write.status === 'rejected')) historyError = 'Listing prices loaded, but history could not be recorded. Try again later.';
        }
        res.json({ candidates, ...(historyError ? { historyError } : {}) });
      } finally {
        visualRequests--;
        clearTimeout(timeout);
        res.off('close', disconnect);
      }
    });
  app.post(
    '/api/products/recognize',
    rateLimit({
      windowMs: 60_000,
      limit: 5,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) =>
        res.status(429).json({
          error: {
            code: 'RECOGNITION_RATE_LIMIT',
            message: 'Please wait a minute before identifying another image.',
          },
        }),
    }),
    (req, _res, next) => {
      if (!req.is('application/json'))
        return next(new ApiError(415, 'JSON_REQUIRED', 'Use application/json for this request.'));
      next();
    },
    express.json({ limit: '14mb', strict: true }),
    async (req, res) => {
      const image = parseImage(req.body);
      if (!options.recognize)
        throw new ApiError(
          503,
          'RECOGNITION_NOT_CONFIGURED',
          'Image recognition is not configured yet. You can enter product details manually.',
        );
      if (recognitionRequests >= 2)
        throw new ApiError(
          503,
          'RECOGNITION_BUSY',
          'Recognition is busy. Please try again shortly.',
        );
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30_000);
      const disconnect = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on('close', disconnect);
      recognitionRequests++;
      try {
        res.json(await options.recognize(image, controller.signal));
      } finally {
        recognitionRequests--;
        clearTimeout(timeout);
        res.off('close', disconnect);
      }
    },
  );
  app.post(
    '/api/products/offers',
    rateLimit({
      windowMs: 60_000,
      limit: 10,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) =>
        res.status(429).json({
          error: {
            code: 'SHOPPING_RATE_LIMIT',
            message: 'Please wait a minute before searching prices again.',
          },
        }),
    }),
    (req, _res, next) => {
      if (!req.is('application/json'))
        return next(new ApiError(415, 'JSON_REQUIRED', 'Use application/json for this request.'));
      next();
    },
    express.json({ limit: '8kb', strict: true }),
    async (req, res) => {
      const parsed = shoppingSchema.safeParse(req.body);
      if (!parsed.success)
        throw new ApiError(
          400,
          'INVALID_SEARCH',
          'Check the product name, model and specifications.',
        );
      if (!options.searchOffers)
        throw new ApiError(
          503,
          'SHOPPING_NOT_CONFIGURED',
          'Price search is not configured yet. Add the SerpApi key on the server.',
        );
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);
      const disconnect = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on('close', disconnect);
      try {
        const result = await options.searchOffers(parsed.data, controller.signal);
        if (options.priceHistory && !parsed.data.similar) {
          try {
            await options.priceHistory.record(parsed.data, result);
            res.json({ ...result, observations: await options.priceHistory.list(parsed.data) });
          } catch {
            res.json({
              ...result,
              historyError: 'Prices loaded, but recorded history is temporarily unavailable.',
            });
          }
        } else res.json(result);
      } finally {
        clearTimeout(timer);
        res.off('close', disconnect);
      }
    },
  );
  app.post(
    '/api/products/history',
    (req, _res, next) => {
      if (!req.is('application/json'))
        return next(new ApiError(415, 'JSON_REQUIRED', 'Use application/json for this request.'));
      next();
    },
    express.json({ limit: '8kb', strict: true }),
    async (req, res) => {
      const parsed = shoppingSchema.safeParse(req.body);
      if (!parsed.success || parsed.data.similar)
        throw new ApiError(
          400,
          'INVALID_SEARCH',
          'Use confirmed product details to load recorded prices.',
        );
      if (!options.priceHistory)
        throw new ApiError(503, 'HISTORY_UNAVAILABLE', 'Recorded prices are not configured yet.');
      res.json({ observations: await options.priceHistory.list(parsed.data) });
    },
  );
  app.get(
    '/api/products/retailer-link/:id',
    rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false }),
    async (req, res) => {
      if (!options.resolveRetailer)
        throw new ApiError(
          503,
          'RETAILER_LINK_UNAVAILABLE',
          'Exact product links are unavailable.',
        );
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const disconnect = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on('close', disconnect);
      try {
        const url = productDestination(
          directRetailerUrl(
            await options.resolveRetailer(String(req.params.id), controller.signal),
          ),
        );
        if (!url)
          throw new ApiError(
            404,
            'RETAILER_LINK_UNAVAILABLE',
            'An exact product page could not be confirmed.',
          );
        res.json({ url });
      } finally {
        clearTimeout(timer);
        res.off('close', disconnect);
      }
    },
  );
  app.get(
    '/api/products/visit/:id',
    rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false }),
    async (req, res) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const disconnect = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on('close', disconnect);
      try {
        if (!options.resolveRetailer) throw new Error('Not configured');
        const direct = productDestination(
          directRetailerUrl(
            await options.resolveRetailer(String(req.params.id), controller.signal),
          ),
        );
        if (!direct) throw new Error('Invalid seller link');
        res.redirect(302, direct);
      } catch {
        res
          .status(502)
          .type('html')
          .send(
            '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Retailer link unavailable</title><body><h1>Retailer link unavailable</h1><p>The direct seller link could not be confirmed. Close this tab, refresh prices and try another listing.</p><p><a href="/">Return to SnapCompare</a></p></body></html>',
          );
      } finally {
        clearTimeout(timer);
        res.off('close', disconnect);
      }
    },
  );
  app.use('/api', requireUser(options.verifyToken));
  app.use('/api', (req, _res, next) => {
    if (['POST', 'PUT'].includes(req.method) && !req.is('application/json'))
      next(new ApiError(415, 'JSON_REQUIRED', 'Use application/json for this request.'));
    else next();
  });
  app.use('/api/history', express.json({ limit: '300kb', strict: true }));
  const accountHistory = () => {
    if (!options.accountHistory) throw new ApiError(503, 'HISTORY_UNAVAILABLE', 'Account history is temporarily unavailable.');
    return options.accountHistory;
  };
  app.get('/api/history', async (_req, res) => {
    res.json({ products: (await accountHistory().list(res.locals['uid'])).map(hydrateProduct) });
  });
  app.put('/api/history/:id', async (req, res) => {
    const { image, ...details } = req.body || {};
    const product = parseProduct(details);
    if (product.demo || req.params.id !== product.id) throw new ApiError(400, 'INVALID_PRODUCT', 'Invalid history product.');
    if (image !== undefined) {
      if (typeof image !== 'string' || image.length > 280000) throw new ApiError(400, 'INVALID_IMAGE', 'History preview is too large.');
      const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(image);
      if (!match) throw new ApiError(400, 'INVALID_IMAGE', 'Invalid history preview.');
      parseImage({ mimeType: match[1], data: match[2] });
    }
    const entry = { ...product, ...(image ? { image } : {}) };
    await accountHistory().save(res.locals['uid'], entry);
    res.json({ product: hydrateProduct(entry) });
  });
  app.delete('/api/history/:id', async (req, res) => {
    const id = productIdSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, 'INVALID_PRODUCT', 'Invalid history identifier.');
    await accountHistory().remove(res.locals['uid'], id.data);
    res.sendStatus(204);
  });
  app.delete('/api/history', async (_req, res) => {
    await accountHistory().clear(res.locals['uid']);
    res.sendStatus(204);
  });
  app.use('/api', express.json({ limit: '128kb', strict: true }));
  app.get('/api/saved-products', async (_req, res) => {
    res.json({ products: (await options.repository.list(res.locals['uid'])).map(hydrateProduct) });
  });
  app.put('/api/saved-products/:id', async (req, res) => {
    const product = parseProduct(req.body);
    if (req.params.id !== product.id)
      throw new ApiError(400, 'INVALID_PRODUCT', 'Product identifier does not match the request.');
    await options.repository.save(res.locals['uid'], product);
    res.json({ product: hydrateProduct(product) });
  });
  app.delete('/api/saved-products/:id', async (req, res) => {
    const id = productIdSchema.safeParse(req.params.id);
    if (!id.success) throw new ApiError(400, 'INVALID_PRODUCT', 'Invalid product identifier.');
    await options.repository.remove(res.locals['uid'], id.data);
    res.sendStatus(204);
  });
  app.post('/api/saved-products/import', async (req, res) => {
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, 'INVALID_IMPORT', 'Import must contain 1–30 unique, valid products.');
    await options.repository.import(res.locals['uid'], parsed.data.products.map(parseProduct));
    res.json({ products: (await options.repository.list(res.locals['uid'])).map(hydrateProduct) });
  });
  app.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'API route not found.')));
  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    const parserError = error as { type?: string };
    const safe =
      error instanceof ApiError
        ? error
        : parserError.type === 'entity.too.large'
          ? new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request is too large.')
          : parserError.type === 'entity.parse.failed'
            ? new ApiError(400, 'INVALID_JSON', 'Invalid JSON request.')
            : new ApiError(500, 'INTERNAL_ERROR', 'The request could not be completed.');
    if (safe.status === 500)
      console.error(JSON.stringify({ requestId: res.locals['requestId'], code: safe.code }));
    res.status(safe.status).json({
      error: { code: safe.code, message: safe.message },
      requestId: res.locals['requestId'],
    });
  };
  app.use(errorHandler);
  return app;
}
