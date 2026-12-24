export interface VisualCandidate {
  title: string;
  retailer: string;
  url: string;
  thumbnail?: string;
  price?: { amount: number; currency: 'INR'; checkedAt: string };
}
