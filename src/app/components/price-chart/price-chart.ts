import { Component, computed, input, signal } from '@angular/core';
import { PricePoint } from '../../models/product';
@Component({
  styleUrl: './price-chart.scss',
  selector: 'app-price-chart',
  templateUrl: './price-chart.html',
})
export class PriceChart {
  readonly history = input<PricePoint[]>([]);
  readonly range = signal('30D');
  readonly ranges = ['7D', '30D', '90D', 'All'];
  readonly visible = computed(() =>
    this.range() === '7D' ? this.history().slice(-2) : this.history(),
  );
  readonly retailers = [
    { key: 'amazon', label: 'Amazon', color: '#7035f5' },
    { key: 'flipkart', label: 'Flipkart', color: '#0caeb5' },
    { key: 'reliance', label: 'Reliance Digital', color: '#f5a20a' },
  ] as const;
  readonly bounds = computed(() => {
    const values = this.history().flatMap((p) => [p.amazon, p.flipkart, p.reliance]);
    const min = Math.floor(Math.min(...values) / 2500) * 2500;
    const max = Math.ceil(Math.max(...values) / 2500) * 2500;
    return { min, max: max === min ? max + 2500 : max };
  });
  readonly ticks = computed(() =>
    Array.from(
      { length: 5 },
      (_, i) => this.bounds().max - ((this.bounds().max - this.bounds().min) * i) / 4,
    ),
  );
  x(index: number) {
    return 66 + index * (574 / Math.max(this.visible().length - 1, 1));
  }
  y(price: number) {
    return 24 + ((this.bounds().max - price) / (this.bounds().max - this.bounds().min)) * 176;
  }
  points(key: 'amazon' | 'flipkart' | 'reliance') {
    return this.visible()
      .map((p, i) => `${this.x(i)},${this.y(p[key])}`)
      .join(' ');
  }
  label(value: number) {
    return `₹${+(value / 1000).toFixed(1)}k`;
  }
}
