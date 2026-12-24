import type { Category } from './product';

export function explicitBrandFromTitle(title: string): string {
  return title.match(/\b(?:H&M|Zara|Uniqlo|Nike|Adidas|Puma|Samsung|OnePlus|Xiaomi|Motorola|Apple|Sony|Lenovo|Asus|Acer|Dell|HP|LG|Whirlpool|Bosch|Haier)\b/i)?.[0] || '';
}

export function explicitProductDetails(title: string, category: Category) {
  if (category === 'Home Appliances') {
    const model = title.match(/\b(?:HW|HWM|HRF|HED|HDW)\d+[a-z0-9]*(?:-[a-z0-9]+)+\b/i)?.[0] || '';
    const capacity = title.match(/\b(\d+(?:\.\d+)?)\s*kg\b/i)?.[1];
    return { model, specs: capacity ? [{ label: 'Capacity', value: capacity + ' kg' }] : [] };
  }
  if (category !== 'Mobiles') return { model: '', specs: [] as { label: string; value: string }[] };
  const model = title.match(/\bOnePlus\s+(N\d+)\b/i)?.[1] || '';
  const memory = title.match(/\b(\d+)\s*GB\s*\+\s*(\d+)\s*(GB|TB)\b/i);
  const specs: { label: string; value: string }[] = [];
  if (memory) specs.push({ label: 'RAM', value: memory[1] + 'GB' }, { label: 'Storage', value: memory[2] + memory[3].toUpperCase() });
  const color = title.match(/\b(?:Midnight\s+|Phantom\s+|Ocean\s+)?(?:Green|Black|White|Blue|Silver|Gold|Pink|Grey|Gray)\b/i)?.[0];
  if (color) specs.push({ label: 'Color', value: color });
  return { model, specs };
}

/** Use explicit product words from the chosen listing, never the retailer's name. */
export function categoryFromTitle(title: string, fallback: Category = 'Other'): Category {
  if (/\b(laptop|notebook|macbook|galaxy\s*book|vivobook|thinkpad)\b/i.test(title)) return 'Laptops';
  if (/\b(headphones?|earbuds?|earphones?|headset|airpods|galaxy\s*buds)\b/i.test(title)) return 'Headphones';
  if (/\b(smartphone|iphone|mobile phone|galaxy\s*[safmz]\d+|oneplus\s+(?:nord|n\d+|\d+)|redmi\s+\w+|moto\s+[ge]\d+)\b/i.test(title)) return 'Mobiles';
  if (/\b(washing machine|washer|refrigerator|fridge|dishwasher|vacuum cleaner|microwave|air conditioner|air purifier)\b/i.test(title)) return 'Home Appliances';
  if (/\b(shoes?|sneakers?|trainers?|sandals?|boots?)\b/i.test(title)) return 'Shoes';
  if (/\b(t[\s-]?shirts?|tees?|jerseys?|hoodies?|hooded|sweatshirts?|sweaters?|jumpers?|pullovers?|shirts?|dress|jeans|trousers?|pants|handbags?|tote bag)\b/i.test(title)) return 'Fashion & Accessories';
  return fallback;
}
