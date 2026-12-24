import { MongoAccountHistory } from './account-history.js';
import { readConfig } from './config.js';
import { firebaseTokenVerifier } from './auth.js';
import { MongoSavedProducts } from './mongo-repository.js';
import { createApp } from './app.js';
import { geminiRecognizer } from './recognition.js';
import { serpShopping } from './shopping.js';
import { MongoPriceHistory } from './price-history.js';
import { serpVisualSearch } from './visual-search.js';
import { serpImportedHistory } from './imported-history.js';
import { budgetedFetch, MongoUsage } from './daily-budget.js';
import { MemorySearchCache, MongoSearchCache } from './search-cache.js';
import { website } from './website.js';
import { resolve } from 'node:path';

const config = readConfig();
const repository = new MongoSavedProducts(config.mongoUri, config.database);
const accountHistory = new MongoAccountHistory(config.mongoUri, config.database);
const priceHistory = new MongoPriceHistory(config.mongoUri, config.database);
const usage = new MongoUsage(config.mongoUri, config.database);
const geminiFetch = budgetedFetch('gemini', config.geminiDailyLimit, usage);
const serpFetch = budgetedFetch('serpapi', config.serpDailyLimit, usage);
const shopping = serpShopping(
  config.serpKey,
  serpFetch,
  config.mongoUri ? new MongoSearchCache(() => usage.db()) : new MemorySearchCache(),
);
const app = createApp({
  repository,
  accountHistory,
  verifyToken: firebaseTokenVerifier(config),
  origins: config.origins,
  recognize: geminiRecognizer(config.geminiKey, config.geminiModel, geminiFetch),
  searchOffers: shopping,
  resolveRetailer: shopping.resolve,
  priceHistory,
  visualSearch: serpVisualSearch(config.serpKey, serpFetch),
  importHistory: serpImportedHistory(config.serpKey, serpFetch),
  clientIpHeader: config.clientIpHeader,
  // In development, `npm start` serves the website instead.
  website: config.production
    ? website(resolve('dist/ProductCompare/browser'), config.projectId)
    : undefined,
});
const server = app.listen(config.port, config.host, () => {
  console.log(`SnapCompare API listening on http://${config.host}:${config.port}`);
  if (!config.mongoUri)
    console.warn('MongoDB is not configured. Add MONGODB_URI to .env to enable account saves.');
});
server.requestTimeout = 15_000;
server.headersTimeout = 20_000;
const shutdown = () => {
  const timeout = setTimeout(() => process.exit(1), 10_000);
  timeout.unref();
  server.close(() => {
    void Promise.allSettled([repository.close(), priceHistory.close(), accountHistory.close(), usage.close()]).finally(() => {
      clearTimeout(timeout);
      process.exit(0);
    });
  });
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
