import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from './auth';
import { createAuthStub } from '../testing/auth-stub';
import { HistoryApi } from './history-api';
import { SAMPLE_PRODUCTS } from '../data/sample-products';

describe('Authenticated history previews', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('uploads a compact preview with metadata, excluding the original and cached prices', async () => {
    const auth = createAuthStub();
    auth.user.set({ uid: 'a', name: 'A', email: 'a@example.com', emailVerified: true });
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: auth }] });
    vi.stubGlobal('Image', class { width = 1200; height = 800; src = ''; async decode() {} });
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillStyle: '', fillRect: vi.fn(), drawImage } as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function(this: HTMLCanvasElement) {
      expect(this.width).toBe(480);
      expect(this.height).toBe(320);
      return 'data:image/jpeg;base64,compact-preview';
    });
    const request = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ product: SAMPLE_PRODUCTS[0] }) });
    vi.stubGlobal('fetch', request);
    await TestBed.inject(HistoryApi).save({ ...SAMPLE_PRODUCTS[0], demo: false, image: 'data:image/png;base64,original-upload' }, 'a', new AbortController().signal);
    const [url, options] = request.mock.calls[0];
    expect(url).toBe(`/api/history/${SAMPLE_PRODUCTS[0].id}`);
    expect(options.headers.Authorization).toBe('Bearer test-token');
    expect(options.cache).toBe('no-store');
    const body = JSON.parse(options.body);
    expect(body.image).toBe('data:image/jpeg;base64,compact-preview');
    expect(options.body).not.toContain('original-upload');
    expect(body.offers).toBeUndefined();
    expect(body.history).toBeUndefined();
    expect(drawImage).toHaveBeenCalled();
  });
});
