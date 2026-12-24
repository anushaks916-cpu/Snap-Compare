import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { RequestHandler } from 'express';
import type { ServerConfig } from './config.js';
import { ApiError } from './errors.js';

export type VerifyToken = (token: string) => Promise<{ uid: string }>;
export function firebaseTokenVerifier(config: ServerConfig): VerifyToken {
  const name = `snapcompare-api-${config.projectId}`;
  const app =
    getApps().find((app) => app.name === name) ||
    initializeApp({ projectId: config.projectId }, name);
  return async (token) => {
    try {
      return await getAuth(app).verifyIdToken(token, config.checkRevoked);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (
        [
          'app/invalid-credential',
          'auth/internal-error',
          'auth/insufficient-permission',
          'auth/certificate-fetch-failed',
        ].includes(code || '')
      )
        throw new ApiError(
          503,
          'AUTH_UNAVAILABLE',
          'Account verification is temporarily unavailable. Please try again.',
        );
      throw new ApiError(
        401,
        'UNAUTHORIZED',
        'Your sign-in session is invalid or expired. Sign in again.',
      );
    }
  };
}
export function requireUser(verify: VerifyToken): RequestHandler {
  return async (req, res, next) => {
    const header = req.headers.authorization;
    const match =
      typeof header === 'string' && header.length <= 16384
        ? /^Bearer ([^\s]+)$/i.exec(header)
        : null;
    if (!match) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Sign in to access saved products.'));
      return;
    }
    try {
      const claims = await verify(match[1]);
      if (!claims.uid || typeof claims.uid !== 'string' || claims.uid.length > 128)
        throw new ApiError(401, 'UNAUTHORIZED', 'Invalid sign-in session.');
      res.locals['uid'] = claims.uid;
      next();
    } catch (error) {
      next(
        error instanceof ApiError
          ? error
          : new ApiError(
              401,
              'UNAUTHORIZED',
              'Your sign-in session is invalid or expired. Sign in again.',
            ),
      );
    }
  };
}
