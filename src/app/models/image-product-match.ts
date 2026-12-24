import type { Product } from './product';
import type { VisualCandidate } from './visual-candidate';

const generic = new Set(('a an the and or x for by with buy online india amazon flipkart myntra shop store official men mens man women womens woman unisex kids boy boys girl girls hoodie hooded hoodies hoody sweatshirt sweatshirts shirt shirts tshirt tshirts tee tees sweater sweaters jumper pullover cotton polyester fleece breathable lightweight comfortable premium solid plain fit regular oversized loose slim graphic printed print colour color colourblocked colorblocked block contrast navy blue light dark red black white green yellow grey gray burgundy maroon pink purple beige brown xs s m l xl xxl xxxl size new full sleeve sleeves long short zip front sports sport wear casual winter summer collection').split(' '));
const words = (title: string) => [...new Set((title.split(/[|:]/)[0].toLowerCase().replace(/t[\s-]?shirts?/g, 'tshirt').match(/[\p{L}\p{N}]+/gu) || []).filter((word) => !generic.has(word) && word.length > 1))];
const size = (text: string) => text.match(/(?:^|[\s,(])(XXXS|XXS|XS|S|M|L|XL|XXL|XXXL|[2-5]XL)(?=$|[\s,):|])/i)?.[1].toUpperCase();
const garment = (text: string) => [
  ['hoodie', /\b(hoodie|hooded|hoody)\b/i],
  ['tshirt', /\bt[\s-]?shirt\b|\btee\b|\bjersey\b/i],
  ['sweatshirt', /\bsweatshirt\b/i],
  ['sweater', /\b(sweater|jumper|pullover)\b/i],
  ['jacket', /\b(jacket|coat)\b/i],
  ['shirt', /\bshirt\b/i],
  ['trousers', /\b(trousers|pants|jeans)\b/i],
].find(([, pattern]) => (pattern as RegExp).test(text))?.[0];
const colors = (text: string) => (text.toLowerCase().match(/\b(navy|blue|red|maroon|burgundy|black|white|grey|gray|green|pink|purple|brown|beige|yellow)\b/g) || [])
  .map((color) => color === 'navy' ? 'blue' : ['maroon', 'burgundy'].includes(color) ? 'red' : color === 'gray' ? 'grey' : color);
const accessory = /\b(case|cover|protector|replacement|charger|cable)\b/i;
const phoneMemory = (title: string) => {
  const match = title.match(/\b(\d+)\s*GB\s*\+\s*(\d+)\s*(GB|TB)\b/i);
  if (match) return [Number(match[1]), Number(match[2]) * (match[3].toUpperCase() === 'TB' ? 1024 : 1)];
  const ram = title.match(/\b(\d+)\s*GB\s*RAM\b/i)?.[1];
  const storage = [...title.matchAll(/\b(\d+)\s*(GB|TB)\b/gi)].map((part) => Number(part[1]) * (part[2].toUpperCase() === 'TB' ? 1024 : 1)).find((amount) => amount >= 32);
  return ram && storage ? [Number(ram), storage] : undefined;
};
const exactModel = (model: string, title: string) => {
  const parts = model.match(/[a-z0-9]+/gi) || [];
  return parts.length > 0 && new RegExp(`(?:^|[^a-z0-9])${parts.join('[\\s._/-]*')}(?![a-z0-9])`, 'i').test(title);
};

/** Distinctive title identity is a candidate link, not proof of the exact article or variant. */
export function relatedImageListing(product: Product, candidate: VisualCandidate): boolean {
  const selected = product.selectedCandidate;
  if (!selected) return false;
  const namedColor = (title: string) => title.match(/\b(Midnight Green|Fresh Mint|Phantom Black|Ocean Blue)\b/i)?.[0].toLowerCase();
  const requestedNamedColor = namedColor(product.specs.find((spec) => spec.label.toLowerCase() === 'color')?.value || selected.title);
  const shownNamedColor = namedColor(candidate.title);
  if (requestedNamedColor && shownNamedColor && requestedNamedColor !== shownNamedColor) return false;
  const requestedMemory = phoneMemory(selected.title), shownMemory = phoneMemory(candidate.title);
  if (requestedMemory && shownMemory && requestedMemory.some((amount, index) => amount !== shownMemory[index])) return false;
  const requestedType = garment(selected.title), shownType = garment(candidate.title);
  if (requestedType && shownType && requestedType !== shownType) return false;
  if (!accessory.test(selected.title) && accessory.test(candidate.title)) return false;
  const colorSpec = product.specs.find((spec) => spec.label.toLowerCase() === 'color')?.value;
  const requestedColors = colors(colorSpec || (colors(product.variant).length ? product.variant : selected.title));
  const shownColors = colors(candidate.title);
  if (requestedColors.length && shownColors.length && !requestedColors.some((color) => shownColors.includes(color))) return false;
  const requestedSize = size(product.specs.find((spec) => spec.label.toLowerCase() === 'size')?.value || product.variant) || size(selected.title);
  const shownSize = size(candidate.title);
  if (requestedSize && shownSize && requestedSize !== shownSize) return false;
  if (candidate.url === selected.url) return true;
  if (product.category === 'Home Appliances' && product.model) {
    const capacity = (title: string) => title.match(/\b(\d+(?:\.\d+)?)\s*kg\b/i)?.[1];
    const wanted = capacity(selected.title), shown = capacity(candidate.title);
    if (wanted && shown && Number(wanted) !== Number(shown)) return false;
    return exactModel(product.model, candidate.title) && !!product.brand &&
      new RegExp(`\\b${product.brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(candidate.title);
  }
  const originalWords = words(selected.title);
  // Preserve shared model/brand words when one retailer translates the description.
  const latinWords = originalWords.filter((word) => /^[a-z0-9]+$/.test(word));
  const identity = latinWords.length >= 2 ? latinWords : originalWords;
  const shown = new Set(words(candidate.title));
  if (identity.length < 2 || !identity.every((word) => shown.has(word))) return false;
  if (product.model && !exactModel(product.model, candidate.title)) return false;
  return true;
}
