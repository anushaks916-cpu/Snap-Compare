import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObservedHistory } from './observed-history';
import { PriceObservation } from '../../models/shopping';

describe('Observed history', () => {
  afterEach(() => vi.restoreAllMocks());
  it('uses actual date ranges and plots only observed retailer listings', async () => {
    const now = Date.parse('2026-11-13T06:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const fixture = TestBed.createComponent(ObservedHistory);
    const rows: PriceObservation[] = [
      {
        listingId: 'a',
        retailer: 'Store A',
        title: 'Model A',
        price: 20000,
        observedAt: new Date(now - 40 * 86400000).toISOString(),
      },
      {
        listingId: 'b',
        retailer: 'Store B',
        title: 'Model A',
        price: 19000,
        observedAt: new Date(now - 86400000).toISOString(),
      },
    ];
    fixture.componentRef.setInput('observations', rows);
    await fixture.whenStable();
    expect(fixture.componentInstance.visible()).toHaveLength(1);
    expect(fixture.nativeElement.querySelectorAll('circle')).toHaveLength(1);
    fixture.componentInstance.range.set('All');
    await fixture.whenStable();
    expect(fixture.componentInstance.series()).toHaveLength(2);
    expect(fixture.nativeElement.querySelectorAll('circle')).toHaveLength(2);
    expect(fixture.nativeElement.textContent).toContain('Store A');
    expect(fixture.nativeElement.textContent).not.toContain('Flipkart');
  });
  it('renders a single observation as a point with finite coordinates', async () => {
    const fixture = TestBed.createComponent(ObservedHistory);
    const row: PriceObservation = {
      listingId: 'a',
      retailer: 'One Store',
      title: 'One model',
      price: 12345,
      observedAt: new Date().toISOString(),
    };
    fixture.componentRef.setInput('observations', [row]);
    await fixture.whenStable();
    expect(fixture.componentInstance.x(row.observedAt)).toBe(320);
    expect(Number.isFinite(fixture.componentInstance.y(row.price))).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('first observation');
  });
});
