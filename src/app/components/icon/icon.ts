import { Component, input } from '@angular/core';
const PATHS: Record<string, string> = {
  mail: 'M3 5h18v14H3V5m0 0 9 8 9-8',
  key: 'M14 6a5 5 0 1 1-3 9l-8 6v-4l3-2v-3l4-2M17 7h.01',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12m13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  'eye-off':
    'm3 3 18 18M10 5l2-.1c6 0 10 7 10 7a20 20 0 0 1-4 4M6 6a22 22 0 0 0-4 6s4 7 10 7c2 0 4-1 5-2M10 10a3 3 0 0 0 4 4',
  logout: 'M10 3H4v18h6M8 12h14m-5-5 5 5-5 5',
  sun: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10Z',
  image: 'M4 7h10M4 7v13h16V10M7 16l4-4 4 4 2-2 3 3M17 3v6M14 6h6M8 10h.01',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  sparkles: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3M21 2v4M19 4h4',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  external: 'M8 4H4v16h16v-4M13 3h8v8M10 14 21 3',
  heart:
    'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8',
  history: 'M3 4v6h6M3 10a9 9 0 1 1 1 8M12 7v5l3 2',
  chart: 'M4 3v17h17M8 15l4-5 4 2 5-7',
  tag: 'M3 3h8l10 10-8 8L3 11V3M7 7h.01',
  close: 'm6 6 12 12M6 18 18 6',
  check: 'm5 12 4 4L19 6',
  chevron: 'm6 9 6 6 6-6',
  info: 'M12 11v6M12 7h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  trophy: 'M8 3h8v7a4 4 0 0 1-8 0V3M8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4M12 14v6M8 21h8',
  trend: 'm3 6 6 6 4-4 8 10M15 18h6v-6',
  wallet: 'M20 8H4V4h14v4M4 8v12h16V8M16 13h6v4h-6v-4',
  phone: 'M7 2h10v20H7V2M10 18h4',
  laptop: 'M4 4h16v12H4V4M2 20h20l-2-4H4l-2 4',
  headphones: 'M3 14v-3a9 9 0 0 1 18 0v3M3 12h4v9H3v-9m14 0h4v9h-4v-9',
  appliance: 'M4 2h16v20H4V2M4 7h16M7 4h.01M10 4h.01M17 14a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  bag: 'M4 7h16l1 14H3L4 7m4 1V6a4 4 0 0 1 8 0v2',
  shield: 'm12 2 9 4v6c0 6-9 10-9 10S3 18 3 12V6l9-4m-4 10 3 3 5-5',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  edit: 'm4 16-1 5 5-1L21 7l-4-4L4 16m10-10 4 4',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',
  grid: 'M3 3h7v7H3V3m11 0h7v7h-7V3M3 14h7v7H3v-7m11 0h7v7h-7v-7',
  clock: 'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
};
@Component({
  selector: 'app-icon',
  templateUrl: './icon.html',
  styleUrl: './icon.scss',
})
export class Icon {
  readonly name = input('sparkles');
  get path() {
    return PATHS[this.name()] || PATHS['sparkles'];
  }
}
