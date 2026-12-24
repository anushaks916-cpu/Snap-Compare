import { afterEach, describe, expect, it, vi } from 'vitest';
import { recognitionPhoto } from './photo';

const large = 'data:image/png;base64,' + 'A'.repeat(2_000_000);
function browserImage(width: number, height: number, encoded: string) {
  vi.stubGlobal('Image', class { width = width; height = height; src = ''; async decode() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() } as any);
  const sizes: number[][] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
    sizes.push([this.width, this.height]);
    return encoded;
  });
  return sizes;
}
describe('Photos sent for recognition', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('shrinks a large photo and keeps its proportions', async () => {
    const sizes = browserImage(4000, 3000, 'data:image/jpeg;base64,small');
    expect(await recognitionPhoto(large)).toBe('data:image/jpeg;base64,small');
    expect(sizes).toEqual([[1600, 1200]]);
  });
  it('leaves small photos unchanged', async () => {
    const small = 'data:image/png;base64,aGVsbG8=';
    expect(await recognitionPhoto(small)).toBe(small);
  });
  it('sends the original when shrinking fails or does not help', async () => {
    browserImage(4000, 3000, 'data:image/jpeg;base64,' + 'A'.repeat(3_000_000));
    expect(await recognitionPhoto(large)).toBe(large);
    vi.stubGlobal('Image', class { src = ''; async decode() { throw new Error('Unreadable'); } });
    expect(await recognitionPhoto(large)).toBe(large);
  });
});
