import { Component, computed, input, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { PriceObservation } from '../../models/shopping';

@Component({
  selector: 'app-observed-history',
  imports: [CurrencyPipe, DatePipe],
  templateUrl: './observed-history.html',
  styleUrl: './observed-history.scss',
})
export class ObservedHistory {
  readonly observations = input<PriceObservation[]>([]);
  readonly range = signal('30D');
  readonly ranges = ['7D', '30D', '90D', 'All'];
  readonly visible = computed(() => {
    const cutoff =
      this.range() === 'All' ? 0 : Date.now() - Number.parseInt(this.range()) * 86400000;
    return this.observations()
      .filter((row) => Date.parse(row.observedAt) >= cutoff)
      .sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
  });
  readonly series = computed(() =>
    [...new Set(this.visible().map((row) => row.listingId))].slice(0, 8).map((id, index) => ({
      id,
      rows: this.visible().filter((row) => row.listingId === id),
      color: [
        '#7035f5',
        '#0caeb5',
        '#f5a20a',
        '#dc418e',
        '#337bd8',
        '#778b22',
        '#ae661a',
        '#6962b5',
      ][index],
    })),
  );
  readonly bounds = computed(() => {
    const prices = this.visible().map((row) => row.price);
    const min = prices.length ? Math.min(...prices) : 0,
      max = prices.length ? Math.max(...prices) : 1;
    const pad = Math.max((max - min) * 0.1, max * 0.02, 1);
    return { min: Math.max(0, min - pad), max: max + pad };
  });
  readonly ticks = computed(() =>
    Array.from(
      { length: 5 },
      (_, i) => this.bounds().max - ((this.bounds().max - this.bounds().min) * i) / 4,
    ),
  );
  x(date: string) {
    const rows = this.visible();
    const first = Date.parse(rows[0]?.observedAt || date),
      last = Date.parse(rows.at(-1)?.observedAt || date);
    return last === first ? 320 : 80 + ((Date.parse(date) - first) / (last - first)) * 530;
  }
  y(price: number) {
    return 20 + ((this.bounds().max - price) / (this.bounds().max - this.bounds().min)) * 170;
  }
  points(rows: PriceObservation[]) {
    return rows.map((row) => `${this.x(row.observedAt)},${this.y(row.price)}`).join(' ');
  }
}
