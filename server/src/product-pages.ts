import { productDestination } from '../../src/app/models/retailer-url.js';
import { publicHttps } from './retailer-links.js';

const excludedHost = /(^|\.)(instagram\.com|facebook\.com|fb\.com|fb\.watch|pinterest\.[a-z.]+|pin\.it|reddit\.com|redd\.it|youtube\.com|youtu\.be|tiktok\.com|twitter\.com|x\.com|threads\.(net|com)|linkedin\.com|snapchat\.com|tumblr\.com|t\.me|telegram\.me|whatsapp\.com|quora\.com|wikipedia\.org|wikimedia\.org|imdb\.com|medium\.com|blogspot\.[a-z.]+|wordpress\.com|gettyimages\.[a-z.]+|shutterstock\.com|alamy\.com|unsplash\.com|pexels\.com)$/i;
const excludedPath = /\/(blog|blogs|news|articles?|stories|editorial|profiles?|people|biography|celebrity|celebrities|reels?|posts?|videos?|watch|shorts|wiki|categories|search)(\/|$)/i;
const excludedTitle = /\b(biography|net worth|who is|celebrity news|instagram post|facebook post|pinterest pin|youtube video|stock photo|stock photography|portrait of|interview with|fan page|official profile)\b/i;
const productPath = /\/(products?|productpage|items?|dp|gp\/product|p|pd|ip|itm|t)\b|\/[^/]*-p\d+|\/\d+\/buy\/?$|\/[^/]+\.prd$/i;

/** Require a product route as well as excluding known non-shopping content. */
export function retailProductCandidate(link: unknown, title: unknown): string | undefined {
  if (typeof title !== 'string' || !title.trim() || excludedTitle.test(title)) return;
  const destination = productDestination(link);
  if (!destination || !publicHttps(destination)) return;
  const url = new URL(destination);
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return; }
  if (excludedHost.test(url.hostname) || excludedPath.test(path) || !productPath.test(path)) return;
  return destination;
}
