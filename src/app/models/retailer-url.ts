/** Product destinations only: no retailer home/search or Google pages. */
export function productDestination(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !url.hostname.includes('.') ||
      /(^|\.)(google\.[a-z.]+|googleadservices\.com|googleusercontent\.com|gstatic\.com|serpapi\.com)$/.test(
        url.hostname,
      ) ||
      /^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[)/.test(url.hostname)
    )
      return null;
    const path = url.pathname;
    if (
      /^\/(?:[a-z]{2}(?:[-/][a-z]{2})?\/?)?$/i.test(path) ||
      /^\/(search|s|catalog|category|categories)(\/|$)/i.test(path)
    )
      return null;
    if (/(^|\.)myntra\.com$/.test(url.hostname) && !/\/\d+\/buy\/?$/i.test(path)) return null;
    if (/(^|\.)zara\.com$/.test(url.hostname) && !/-p\d+/i.test(path)) return null;
    if (/(^|\.)flipkart\.com$/.test(url.hostname) && !/\/p\/itm/i.test(path)) return null;
    if (
      /(^|\.)amazon\.(in|com)$/.test(url.hostname) &&
      !/\/(dp|gp\/product)\/[a-z0-9]{10}(\/|$)/i.test(path)
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}
