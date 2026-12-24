import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { UploadPanel } from './upload-panel';
import { RecognitionApi } from '../../services/recognition-api';
import { ProductStore } from '../../services/product-store';
import { DraftProduct } from '../../models/product';
import { Recognition } from '../../models/recognition';

const result: Recognition = {
  status: 'identified',
  name: 'Sony WH-1000XM5',
  brand: 'Sony',
  model: 'WH-1000XM5',
  variant: '',
  category: 'Headphones',
  specs: [],
};
function setup() {
  const draft = signal<DraftProduct | null>(null);
  const store = {
    draft, selected: signal<{ id: string } | null>(null), interaction: signal(0), begin: vi.fn(),
    startPhoto: vi.fn(() => { store.interaction.update((value) => value + 1); return 'photo-id'; }),
    updatePhoto: vi.fn(),
    confirmPhoto: vi.fn(),
  };
  const identify = vi.fn<(image: string, signal: AbortSignal) => Promise<Recognition>>();
  TestBed.configureTestingModule({
    providers: [
      { provide: ProductStore, useValue: store },
      { provide: RecognitionApi, useValue: { identify } },
    ],
  });
  const panel = TestBed.runInInjectionContext(() => new UploadPanel());
  // File reading is independent of this asynchronous request race.
  const start = (image = 'data:image/png;base64,aGVsbG8=') =>
    (panel as unknown as { identify(image: string): Promise<void> }).identify(image);
  return { panel, store, identify, start };
}
describe('Screenshot recognition flow', () => {
  it('opens Insights automatically when the uploaded file is read, before recognition finishes', async () => {
    const { panel, store, identify } = setup();
    identify.mockReturnValue(new Promise(() => {}));
    const NativeReader = globalThis.FileReader;
    class Reader {
      result = 'data:image/jpeg;base64,/9j/';
      onload?: () => void;
      abort() {}
      readAsDataURL() { this.onload?.(); }
    }
    vi.stubGlobal('FileReader', Reader);
    try {
      panel.choose({ target: { files: [new File(['photo'], 'product.jpg', { type: 'image/jpeg' })], value: '' } } as unknown as Event);
      expect(store.startPhoto).toHaveBeenCalledWith('data:image/jpeg;base64,/9j/');
      expect(identify).toHaveBeenCalledOnce();
      expect(store.confirmPhoto).not.toHaveBeenCalled();
      expect(panel.recognizing()).toBe(true);
      panel.cancel();
    } finally {
      globalThis.FileReader = NativeReader;
    }
  });
  it('waits for Compare prices before opening Insights for an uploaded photo', async () => {
    const { panel, store, identify, start } = setup();
    identify.mockResolvedValue(result);
    await start();
    expect(store.draft()).toBeNull();
    expect(store.startPhoto).not.toHaveBeenCalled();
    expect(panel.recognizedDraft()?.name).toBe(result.name);
    panel.comparePrices();
    expect(store.startPhoto).toHaveBeenCalledOnce();
    expect(store.updatePhoto).toHaveBeenCalledWith('photo-id', expect.objectContaining({ name: result.name, recognition: 'identified' }));
    expect(store.confirmPhoto).not.toHaveBeenCalled();
    expect(panel.recognizing()).toBe(false);
  });
  it('opens photo search before Gemini completes without accepting guessed metadata', () => {
    const { panel, store } = setup();
    panel.uploadedImage.set('data:image/jpeg;base64,/9j/');
    panel.comparePrices();
    expect(store.startPhoto).toHaveBeenCalledWith('data:image/jpeg;base64,/9j/');
    expect(store.confirmPhoto).not.toHaveBeenCalled();
    expect(store.updatePhoto).not.toHaveBeenCalled();
  });
  it('keeps manual entry available when backend recognition fails', async () => {
    const { panel, store, identify, start } = setup();
    identify.mockRejectedValue(new Error('Recognition is not configured.'));
    await start();
    expect(store.draft()).toBeNull();
    expect(store.startPhoto).not.toHaveBeenCalled();
    expect(panel.recognizedDraft()).toEqual(expect.objectContaining({ recognition: 'unavailable', recognitionMessage: 'Recognition is not configured.', name: '' }));
  });
  it('ignores responses after cancellation or manual search', async () => {
    const { panel, store, identify, start } = setup();
    let resolve!: (result: Recognition) => void;
    identify.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const pending = start();
    panel.query = 'My laptop';
    panel.search();
    resolve(result);
    await pending;
    expect(store.draft()).toBeNull();
    expect(store.updatePhoto).not.toHaveBeenCalled();
    expect(store.begin).toHaveBeenCalledWith('My laptop');
    expect(identify.mock.calls[0][1].aborted).toBe(true);
  });
  it('ignores a stale response after a newer upload completes', async () => {
    const { panel, store, identify, start } = setup();
    let resolve!: (result: Recognition) => void;
    identify
      .mockReturnValueOnce(
        new Promise((done) => {
          resolve = done;
        }),
      )
      .mockResolvedValueOnce({ ...result, name: 'New product' });
    const old = start();
    await start();
    resolve(result);
    await old;
    expect(store.updatePhoto).not.toHaveBeenCalled();
    expect(panel.recognizedDraft()?.name).toBe('New product');
  });
  it('does not replace a product opened elsewhere while recognition is pending', async () => {
    const { store, identify, start } = setup();
    let resolve!: (result: Recognition) => void;
    identify.mockReturnValue(new Promise((done) => { resolve = done; }));
    const pending = start();
    store.interaction.update((value) => value + 1);
    resolve(result); await pending;
    expect(store.draft()).toBeNull();
  });
});
