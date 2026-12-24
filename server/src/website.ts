import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import express, { Router } from 'express';
import helmet from 'helmet';

/** Serves the compiled Angular app. Unknown page URLs return index.html so deep links work. */
export function website(directory: string, firebaseProjectId: string): Router {
  const index = readFileSync(join(directory, 'index.html'), 'utf8');
  const inlineScripts = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, source]) => `'sha256-${createHash('sha256').update(source).digest('base64')}'`,
  );
  const router = Router();
  const headers = helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", ...inlineScripts, 'https://apis.google.com'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https://*.googleapis.com', 'https://apis.google.com'],
        frameSrc: [`https://${firebaseProjectId}.firebaseapp.com`],
      },
    },
    // Firebase Google sign-in uses a popup that must be able to report back to this page.
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  router.use((req, res, next) => (isApi(req.path) ? next('router') : headers(req, res, next)));
  router.use(
    express.static(directory, {
      index: false,
      setHeaders: (res, path) => {
        // Angular adds a content hash to these names, so they never change.
        if (/-[A-Z0-9]{8}\.(?:js|css)$/.test(path))
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        else res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  router.get('/{*page}', (req, res, next) => {
    // A missing asset must be a 404, not an HTML page.
    if (/\.[a-z0-9]+$/i.test(req.path) && req.path !== '/index.html') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(index);
  });
  return router;
}
const isApi = (path: string) => /^\/api(?:\/|$)/i.test(path);
