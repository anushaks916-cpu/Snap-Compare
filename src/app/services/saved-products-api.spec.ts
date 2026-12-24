import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from './auth';
import { createAuthStub } from '../testing/auth-stub';
import { SavedProductsApi, SavedApiError } from './saved-products-api';
import { SAMPLE_PRODUCTS } from '../data/sample-products';

describe('Saved-products API client', () => {
  let auth: ReturnType<typeof createAuthStub>, request: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    auth = createAuthStub();
    auth.user.set({ uid: 'a', name: 'A', email: 'a@example.com', emailVerified: true });
    request = vi.fn();
    vi.stubGlobal('fetch', request);
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: auth }] });
  });
  afterEach(() => vi.unstubAllGlobals());
  const response = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  it('sends a Firebase token and metadata only, never screenshots or client price claims', async () => {
    request.mockResolvedValue(response(200, { product: SAMPLE_PRODUCTS[0] }));
    const api = TestBed.inject(SavedProductsApi);
    await api.save(
      { ...SAMPLE_PRODUCTS[0], image: 'data:image/png;base64,private' },
      'a',
      new AbortController().signal,
    );
    const [path, options] = request.mock.calls[0];
    expect(path).toBe(`/api/saved-products/${SAMPLE_PRODUCTS[0].id}`);
    expect(options.headers.Authorization).toBe('Bearer test-token');
    const body = JSON.parse(options.body);
    expect(body.image).toBeUndefined();
    expect(body.offers).toBeUndefined();
    expect(body.history).toBeUndefined();
    expect(body.analysis).toBeUndefined();
    expect(options.credentials).toBe('omit');
  });
  it('does not send a request if the account changes while acquiring a token', async () => {
    let resolve!: (token: string) => void;
    auth.getIdToken.mockImplementationOnce(() => new Promise<string>((done) => (resolve = done)));
    const api = TestBed.inject(SavedProductsApi);
    const loading = api.list('a', new AbortController().signal);
    auth.user.set({ uid: 'b', name: 'B', email: 'b@example.com', emailVerified: true });
    resolve('token-for-b');
    await expect(loading).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).not.toHaveBeenCalled();
  });
  it('uses safe API errors and does not echo server internals', async () => {
    request.mockResolvedValue(
      response(503, {
        error: { code: 'DATABASE_UNAVAILABLE', message: 'mongodb://secret:password@host' },
      }),
    );
    const api = TestBed.inject(SavedProductsApi);
    try {
      await api.list('a', new AbortController().signal);
      throw new Error('Expected rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(SavedApiError);
      expect((error as Error).message).not.toContain('password');
      expect((error as Error).message).toContain('device saves are unchanged');
    }
  });
});
