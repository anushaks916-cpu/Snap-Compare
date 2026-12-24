import { Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { productDestination } from '../../models/retailer-url';
import type { Product } from '../../models/product';

import type { VisualCandidate as Candidate } from '../../models/visual-candidate';

@Component({
  selector: 'app-visual-matches',
  templateUrl: './visual-matches.html',
  styleUrl: './visual-matches.scss',
})
export class VisualMatches {
  readonly image = input.required<string>();
  readonly product = input<Product>();
  readonly automatic = input(false);
  readonly chosen = output<Candidate>();
  readonly results = output<Candidate[]>();
  readonly selectedUrl = input('');
  readonly candidates = signal<Candidate[]>([]);
  readonly expanded = signal(false);
  readonly visibleCandidates = computed(() => this.expanded() ? this.candidates() : this.candidates().slice(0, 12));
  readonly loading = signal(false);
  readonly searched = signal(false);
  readonly error = signal('');
  private controller?: AbortController;
  constructor() {
    effect((cleanup) => {
      this.image();
      const automatic = this.automatic();
      this.candidates.set([]);
      this.expanded.set(false);
      this.results.emit([]);
      this.searched.set(false);
      this.error.set('');
      this.loading.set(false);
      cleanup(() => this.controller?.abort());
      if (automatic) untracked(() => { void this.search(); });
    });
  }
  private async compressedPhoto(source: string) {
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(source))
      throw new Error('Upload the original photo again to use visual search.');
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare the photo.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.65, 0.45, 0.25]) {
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (data.length * 3 / 4 <= 490_000) return { mimeType: 'image/jpeg', data };
    }
    throw new Error('This photo is too detailed. Crop it to the product and try again.');
  }
  async search() {
    if (this.loading()) return;
    this.expanded.set(false);
    const controller = new AbortController();
    this.controller?.abort();
    this.controller = controller;
    this.loading.set(true);
    this.error.set('');
    try {
      const image = await this.compressedPhoto(this.image());
      const product = this.product();
      const query = product ? { name: product.name, brand: product.brand, model: product.model, variant: product.variant, category: product.category, specs: product.specs } : undefined;
      if (controller.signal.aborted) return;
      const response = await fetch('/api/products/visual-search', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, query }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(body?.candidates))
        throw new Error(body?.error?.message || 'Visual search is unavailable. Please try again.');
      if (controller.signal.aborted) return;
      this.candidates.set(body.candidates.filter((row: Candidate) =>
        typeof row?.title === 'string' && typeof row?.retailer === 'string' && productDestination(row.url)));
      this.results.emit(this.candidates());
      this.searched.set(true);
    } catch (error) {
      if (!controller.signal.aborted)
        this.error.set(error instanceof Error ? error.message : 'Visual search could not connect.');
    } finally {
      if (!controller.signal.aborted) this.loading.set(false);
    }
  }
}
