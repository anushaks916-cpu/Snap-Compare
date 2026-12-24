import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  FIREBASE_PROJECT_ID: z
    .string()
    .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
    .default('snapcompare-anusha-261112'),
  FIREBASE_CHECK_REVOKED_TOKENS: z.enum(['true', 'false']).default('false'),
  MONGODB_URI: z.string().default(''),
  GEMINI_API_KEY: z.string().trim().default(''),
  SERPAPI_API_KEY: z.string().trim().default(''),
  GEMINI_MODEL: z
    .string()
    .regex(/^gemini-[a-zA-Z0-9._-]+$/)
    .default('gemini-flash-lite-latest'),
  MONGODB_DATABASE: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,63}$/)
    .default('snapcompare'),
  CORS_ORIGINS: z.string().default(''),
  // Render sets this to the service's own https://….onrender.com address.
  RENDER_EXTERNAL_URL: z.string().default(''),
  CLIENT_IP_HEADER: z
    .string()
    .regex(/^[a-z0-9-]*$/i)
    .default(''),
  GEMINI_DAILY_LIMIT: z.coerce.number().int().min(0).default(100),
  SERPAPI_DAILY_LIMIT: z.coerce.number().int().min(0).default(50),
});
export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = schema.safeParse(env);
  if (!result.success)
    throw new Error(
      `Invalid server configuration: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  const config = result.data;
  if (config.MONGODB_URI && !/^mongodb(?:\+srv)?:\/\//.test(config.MONGODB_URI))
    throw new Error('MONGODB_URI must be a MongoDB connection URI.');
  const configured = [...config.CORS_ORIGINS.split(','), config.RENDER_EXTERNAL_URL]
    .map((value) => value.trim())
    .filter(Boolean);
  const origins = configured.length
    ? [...new Set(configured)]
    : ['http://localhost:4200', 'http://localhost:4201'];
  if (
    !origins.length ||
    origins.some((origin) => {
      try {
        const url = new URL(origin);
        return url.origin !== origin || !['http:', 'https:'].includes(url.protocol);
      } catch {
        return true;
      }
    })
  )
    throw new Error('CORS_ORIGINS must contain explicit HTTP(S) origins.');
  if (config.NODE_ENV === 'production' && origins.some((origin) => !origin.startsWith('https://')))
    throw new Error('Production CORS origins must use HTTPS.');
  if (env.FIREBASE_AUTH_EMULATOR_HOST)
    throw new Error(
      'This server requires real Firebase token verification. Remove FIREBASE_AUTH_EMULATOR_HOST.',
    );
  return {
    host: config.HOST,
    port: config.PORT,
    projectId: config.FIREBASE_PROJECT_ID,
    checkRevoked: config.FIREBASE_CHECK_REVOKED_TOKENS === 'true',
    mongoUri: config.MONGODB_URI,
    geminiKey: config.GEMINI_API_KEY,
    serpKey: config.SERPAPI_API_KEY,
    geminiModel: config.GEMINI_MODEL,
    database: config.MONGODB_DATABASE,
    origins,
    clientIpHeader: config.CLIENT_IP_HEADER,
    geminiDailyLimit: config.GEMINI_DAILY_LIMIT,
    serpDailyLimit: config.SERPAPI_DAILY_LIMIT,
    production: config.NODE_ENV === 'production',
  };
}
export type ServerConfig = ReturnType<typeof readConfig>;
