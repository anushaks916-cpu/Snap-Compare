import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProductStore } from '../../services/product-store';
import { Icon } from '../icon/icon';
import { RecognitionApi } from '../../services/recognition-api';
import type { DraftProduct } from '../../models/product';
@Component({
  styleUrl: './upload-panel.scss',
  selector: 'app-upload-panel',
  imports: [FormsModule, Icon],
  templateUrl: './upload-panel.html',
})
export class UploadPanel {
  readonly store = inject(ProductStore);
  readonly error = signal('');
  readonly dragging = signal(false);
  readonly recognizing = signal(false);
  private readonly api = inject(RecognitionApi);
  private controller?: AbortController;
  private reader?: FileReader;
  readonly uploadedImage = signal('');
  readonly recognizedDraft = signal<DraftProduct | null>(null);
  private photoId?: string;
  comparePrices() {
    const draft = this.recognizedDraft();
    const image = draft?.image || this.uploadedImage();
    if (!image) return;
    this.photoId = this.store.startPhoto(image);
    if (draft) this.store.updatePhoto(this.photoId, draft);
  }
  editDetails() {
    const draft = this.recognizedDraft();
    if (draft) this.store.draft.set({ ...draft });
  }
  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }
  cancel() {
    this.controller?.abort();
    this.reader?.abort();
    this.recognizing.set(false);
  }
  manually() {
    this.cancel();
    this.store.begin('', 'Other', this.uploadedImage() || undefined);
  }
  query = '';
  search() {
    if (this.query.trim()) {
      this.cancel();
      this.error.set('');
      this.store.begin(this.query.trim());
    } else this.error.set('Enter a brand, model or product name to continue.');
  }
  drop(event: DragEvent) {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files[0];
    if (file) this.load(file);
  }
  choose(event: Event) {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (file) this.load(file);
    target.value = '';
  }
  private load(file: File) {
    this.cancel();
    this.uploadedImage.set('');
    this.recognizedDraft.set(null);
    this.photoId = undefined;
    this.error.set('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.error.set('Please choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      this.error.set('This image is too large. Please choose a file under 10MB.');
      return;
    }
    const reader = new FileReader();
    this.reader = reader;
    reader.onload = () => {
      const image = String(reader.result);
      this.uploadedImage.set(image);
      this.comparePrices();
      void this.identify(image);
    };
    reader.onerror = () => this.error.set('We could not read that image. Please try another file.');
    reader.readAsDataURL(file);
  }
  private async identify(image: string) {
    const interaction = this.store.interaction();
    const controller = new AbortController();
    this.controller = controller;
    this.recognizing.set(true);
    try {
      const result = await this.api.identify(image, controller.signal);
      if (
        controller.signal.aborted ||
        this.controller !== controller ||
        (this.store.interaction() !== interaction && !(this.photoId && this.store.selected()?.id === this.photoId))
      )
        return;
      this.recognizedDraft.set({ ...result, image, recognition: result.status });
      if (this.photoId) this.store.updatePhoto(this.photoId, { ...result, image, recognition: result.status });
    } catch (error) {
      if (
        controller.signal.aborted ||
        this.controller !== controller ||
        (this.store.interaction() !== interaction && !(this.photoId && this.store.selected()?.id === this.photoId))
      )
        return;
      this.recognizedDraft.set({
        name: '',
        brand: '',
        model: '',
        variant: '',
        category: 'Other',
        image,
        recognition: 'unavailable',
        recognitionMessage:
          error instanceof Error
            ? error.message
            : 'Recognition is unavailable. Enter details manually.',
      });
      if (this.photoId) this.store.updatePhoto(this.photoId, this.recognizedDraft()!);
    } finally {
      if (this.controller === controller) this.recognizing.set(false);
    }
  }
}
