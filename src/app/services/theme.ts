import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark';

@Injectable({ providedIn: 'root' })
export class Theme {
  private readonly document = inject(DOCUMENT);
  readonly mode = signal<ThemeMode>(this.initialMode());

  constructor() {
    this.apply(this.mode());
  }

  setMode(mode: ThemeMode) {
    this.mode.set(mode);
    this.apply(mode);
    try {
      localStorage.setItem('snapcompare.theme', mode);
    } catch {
      /* Theme still works when browser storage is unavailable. */
    }
  }

  private initialMode(): ThemeMode {
    try {
      const saved = localStorage.getItem('snapcompare.theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      /* Fall back to device preference. */
    }
    return this.document.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }

  private apply(mode: ThemeMode) {
    this.document.documentElement.dataset['theme'] = mode;
    this.document.documentElement.style.colorScheme = mode;
    this.document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', mode === 'dark' ? '#15121e' : '#6727ed');
  }
}
