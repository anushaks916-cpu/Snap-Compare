import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VisualMatches } from './visual-matches';

describe('Photo search', () => {
  it('shows 12 initially and reveals every remaining result with one View more click', () => {
    const fixture = setup();
    fixture.componentInstance.candidates.set(Array.from({ length: 37 }, (_, index) => ({ title: `Product ${index}`, retailer: 'Store', url: `https://example.com/products/${index}` })));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('article')).toHaveLength(12);
    const button = [...fixture.nativeElement.querySelectorAll('button')].find((element: any) => element.textContent.includes('View more')) as HTMLButtonElement;
    button.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('article')).toHaveLength(37);
    expect(fixture.nativeElement.textContent).toContain('Showing 37 of 37');
    fixture.componentRef.setInput('image', 'data:image/jpeg;base64,/9j/AA==');
    fixture.detectChanges();
    expect(fixture.componentInstance.expanded()).toBe(false);
  });
  afterEach(() => vi.unstubAllGlobals());
  function setup() {
    const fixture = TestBed.createComponent(VisualMatches);
    fixture.componentRef.setInput('image', 'data:image/jpeg;base64,/9j/');
    fixture.detectChanges();
    // Image encoding is browser-dependent; exercise the request and lifecycle separately.
    vi.spyOn(fixture.componentInstance as any, 'compressedPhoto').mockResolvedValue({ mimeType: 'image/jpeg', data: '/9j/' });
    return fixture;
  }
  it('waits for an explicit photo-search action and keeps results labelled unverified', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ candidates: [
      { title: 'Navy hoodie', retailer: 'Store', url: 'https://example.com/products/hoodie' },
      { title: 'Unsafe', retailer: 'Store', url: 'javascript:alert(1)' },
    ] })));
    vi.stubGlobal('fetch', fetch);
    const fixture = setup();
    expect(fetch).not.toHaveBeenCalled();
    await fixture.componentInstance.search();
    fixture.detectChanges();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.candidates()).toHaveLength(1);
    expect(fixture.nativeElement.textContent).toContain('Visual candidate');
    expect(fixture.nativeElement.textContent).toContain('not verified');
    expect(fixture.nativeElement.textContent).toContain('SerpApi and Google');
  });
  it('shows provider errors without inventing candidates', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Visual search unavailable' } }), { status: 502 })));
    const fixture = setup();
    await fixture.componentInstance.search();
    expect(fixture.componentInstance.error()).toBe('Visual search unavailable');
    expect(fixture.componentInstance.candidates()).toEqual([]);
    expect(fixture.componentInstance.loading()).toBe(false);
  });
  it('starts directly from the uploaded image when automatic search is enabled', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ candidates: [] })));
    vi.stubGlobal('fetch', fetch);
    const fixture = setup();
    fixture.componentRef.setInput('automatic', true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.image.mimeType).toBe('image/jpeg');
    expect(body.query).toBeUndefined();
    await expect.poll(() => fixture.componentInstance.searched()).toBe(true);
  });
  it('discards results when the selected image changes', async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((done) => { resolve = done; })));
    const fixture = setup();
    const pending = fixture.componentInstance.search();
    await Promise.resolve();
    fixture.componentRef.setInput('image', 'data:image/jpeg;base64,/9j/AA==');
    fixture.detectChanges();
    resolve(new Response(JSON.stringify({ candidates: [{ title: 'Old photo', retailer: 'Store', url: 'https://example.com/products/old' }] })));
    await pending;
    expect(fixture.componentInstance.candidates()).toEqual([]);
    expect(fixture.componentInstance.searched()).toBe(false);
  });
});
