import type { ShoppingQuery } from '../../src/app/models/shopping.js';

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const word = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const colorPattern =
  /\b(black|white|blue|red|green|pink|purple|silver|gold|grey|gray|beige|brown|maroon|burgundy)\b/gi;
const color = (s: string) =>
  [...s.matchAll(colorPattern)].map((m) => m[1].toLowerCase().replace('gray', 'grey'));
const source = (q: ShoppingQuery) =>
  [q.name, q.model, q.variant, ...q.specs.map((s) => s.value)].join(' ');
const capacityValues = (s: string) =>
  [...s.matchAll(/\b(\d+(?:\.\d+)?)\s*(GB|TB|जीबी|टीबी)\b/gi)].map(
    (m) => Number(m[1]) * (/tb|टीबी/i.test(m[2]) ? 1024 : 1),
  );
function capacity(s: string, role: string): number | undefined {
  const combined = s.match(/\b(\d+)\s*GB\s*\+\s*(\d+)\s*(GB|TB)\b/i);
  if (combined) return role === 'ram' ? Number(combined[1]) : Number(combined[2]) * (combined[3].toUpperCase() === 'TB' ? 1024 : 1);
  const unit = '(GB|TB)';
  const patterns =
    role === 'ram'
      ? [
          `(\\d+(?:\\.\\d+)?)\\s*${unit}\\s*(?:LPDDR\\w*\\s*)?(?:RAM|memory)`,
          `(?:RAM|memory)\\s*[:=-]?\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}`,
        ]
      : [
          `(\\d+(?:\\.\\d+)?)\\s*${unit}\\s*(?:SSD|HDD|storage|ROM)`,
          `(?:SSD|HDD|storage|ROM)\\s*[:=-]?\\s*(\\d+(?:\\.\\d+)?)\\s*${unit}`,
        ];
  for (const pattern of patterns) {
    const m = new RegExp(pattern, 'i').exec(s);
    if (m) return Number(m[1]) * (m[2].toLowerCase() === 'tb' ? 1024 : 1);
  }
  return undefined;
}
function wantedCapacity(q: ShoppingQuery, role: string) {
  const field = q.specs.find((s) => s.label.toLowerCase() === role)?.value;
  if (field) return capacityValues(field)[0];
  const text = source(q),
    explicit = capacity(text, role);
  return (
    explicit ??
    (role === 'storage' && q.category === 'Mobiles'
      ? capacityValues(text)
          .filter((v) => v >= 32)
          .at(-1)
      : undefined)
  );
}
export function listingCondition(
  text: string,
): 'New' | 'Refurbished' | 'Used' | 'Open box' | 'Not specified' {
  if (/\b(refurbished|renewed|refurb)\b/i.test(text)) return 'Refurbished';
  if (/\b(open[ -]?box)\b/i.test(text)) return 'Open box';
  if (/\b(used|pre[ -]?owned|second[ -]?hand)\b/i.test(text)) return 'Used';
  if (
    /\bbrand[ -]?new\b|\bcondition\s*[:=-]?\s*new\b|\bnew\s*(sealed|unopened)\b|\bnew\s*$/i.test(
      text,
    )
  )
    return 'New';
  return 'Not specified';
}
export function modelInTitle(model: string, title: string): boolean {
  model = model.replace(/(\d)\s*\+/g, '$1 Plus');
  title = title.replace(/(\d)\s*\+/g, '$1 Plus');
  const parts = model.match(/[a-z0-9]+/gi) || [];
  return (
    !!parts.length &&
    new RegExp(`(?:^|[^a-z0-9])${parts.map(word).join('[\\s._/-]*')}(?![a-z0-9])`, 'i').test(title)
  );
}
function tiers(text: string) {
  text = text.replace(/(\d)\s*\+/g, '$1 Plus');
  return [...text.toLowerCase().matchAll(/\b(ultra|plus|pro|max|mini|lite|fe|edge)\b/g)]
    .map((m) => m[1])
    .sort()
    .join('|');
}
export function conflictingConfiguration(q: ShoppingQuery, title: string): boolean {
  const requested = source(q);
  if (
    /\b(case|cover|protector|replacement|compatible with)\b/i.test(title) &&
    !/\b(case|cover|protector|replacement|compatible with)\b/i.test(requested)
  )
    return true;
  const actualCondition = listingCondition(title),
    wantedCondition = listingCondition(requested);
  if (
    actualCondition !== 'Not specified' &&
    actualCondition !== (wantedCondition === 'Not specified' ? 'New' : wantedCondition)
  )
    return true;
  if (
    ['Mobiles', 'Laptops', 'Headphones'].includes(q.category) &&
    tiers(title) !== tiers(requested)
  )
    return true;
  const expectedColors = color(
    `${q.variant} ${q.specs
      .filter((s) => s.label.toLowerCase() === 'color')
      .map((s) => s.value)
      .join(' ')} ${q.name}`,
  );
  const actualColors = color(title);
  if (
    expectedColors.length &&
    actualColors.length &&
    !expectedColors.some((c) => actualColors.includes(c))
  )
    return true;
  for (const role of ['ram', 'storage']) {
    const expected = wantedCapacity(q, role),
      actual = capacity(title, role);
    if (expected !== undefined && actual !== undefined && expected !== actual) return true;
  }
  if (q.category === 'Mobiles') {
    const expected = wantedCapacity(q, 'storage'),
      actual =
        capacity(title, 'storage') ??
        capacityValues(title)
          .filter((v) => v >= 32)
          .at(-1);
    if (expected !== undefined && actual !== undefined && expected !== actual) return true;
    const evidence =
      capacity(title, 'storage') ??
      capacityValues(title).find((value) => value === expected || value >= 32);
    if (evidence === undefined) return true;
  }
  if (q.category === 'Laptops') {
    const requestedProcessors = requested.match(/\b\d{4,5}[a-z]{1,3}\b/gi) || [];
    const shownProcessors = title.match(/\b\d{4,5}[a-z]{1,3}\b/gi) || [];
    if (
      requestedProcessors.length &&
      shownProcessors.length &&
      !requestedProcessors.some((p) => shownProcessors.some((v) => clean(p) === clean(v)))
    )
      return true;
  }
  const capacityField = q.specs.find((s) => s.label.toLowerCase() === 'capacity')?.value;
  if (capacityField) {
    const expected = capacityField.match(/(\d+(?:\.\d+)?)\s*(kg|litres?|liters?|l|tons?)\b/i);
    const actual = title.match(/(\d+(?:\.\d+)?)\s*(kg|litres?|liters?|l|tons?)\b/i);
    const unit = (value: string) => (/^l/i.test(value) ? 'l' : /^ton/i.test(value) ? 'ton' : 'kg');
    if (
      expected &&
      actual &&
      unit(expected[2]) === unit(actual[2]) &&
      Number(expected[1]) !== Number(actual[1])
    )
      return true;
  }
  if (q.category === 'Shoes' || q.category === 'Fashion & Accessories') {
    const expected = q.specs.find((s) => s.label.toLowerCase() === 'size')?.value;
    const shown = title.match(
      /\b(?:size|UK|US|EU)\s*[:=-]?\s*(\d+(?:\.\d+)?|XXXL|XXL|XXS|XL|XS|S|M|L)\b/i,
    );
    if (
      expected &&
      shown &&
      !new RegExp(`(?:^|[^a-z0-9])${word(shown[1])}(?![a-z0-9])`, 'i').test(expected)
    )
      return true;
  }
  // Regional/full SKU codes explicitly present in a listing must agree.
  const codes = q.model.match(/\b(?:NP\d|SM-?[a-z]?\d)[a-z0-9]*(?:-[a-z0-9]+)?\b/gi) || [];
  const shownCodes = title.match(/\b(?:NP\d|SM-?[a-z]?\d)[a-z0-9]*(?:-[a-z0-9]+)?\b/gi) || [];
  if (
    codes.length &&
    shownCodes.length &&
    !codes.some((code) => shownCodes.some((shown) => clean(code) === clean(shown)))
  )
    return true;
  return false;
}
export function inspectListing(q: ShoppingQuery, title: string, conditionHint = '') {
  const condition = listingCondition(`${title} ${conditionHint}`);
  const rejected = conflictingConfiguration(q, `${title} ${conditionHint}`);
  const modelMatched =
    !!q.model.trim() &&
    modelInTitle(q.model, title) &&
    (!q.brand || clean(title).includes(clean(q.brand)));
  const missing: string[] = [];
  if (!modelMatched) missing.push('Model/SKU');
  for (const spec of q.specs.filter(
    (s) =>
      s.value.trim() &&
      ['storage', 'ram', 'capacity', 'size', 'color', 'processor'].includes(s.label.toLowerCase()),
  )) {
    const label = spec.label.toLowerCase();
    const present =
      label === 'size'
        ? modelInTitle(spec.value, title)
        : label === 'color'
          ? color(spec.value).some((value) => color(title).includes(value))
          : !clean(spec.value) || clean(title).includes(clean(spec.value));
    if (!present) missing.push(spec.label);
  }
  if (q.variant && !clean(title).includes(clean(q.variant))) missing.push('Variant');
  const storage = wantedCapacity(q, 'storage');
  if (q.category === 'Mobiles' && storage === undefined) missing.push('Select storage');
  if (q.category === 'Mobiles' && storage !== undefined && !capacityValues(title).includes(storage))
    missing.push('Storage');
  if (q.category === 'Laptops')
    for (const role of ['ram', 'storage'])
      if (wantedCapacity(q, role) === undefined) missing.push(`Select ${role.toUpperCase()}`);
  if (['Mobiles', 'Headphones'].includes(q.category) && !color(source(q)).length)
    missing.push('Select color');
  if (condition === 'Not specified') missing.push('Condition');
  const comparable = !rejected && modelMatched && !missing.length;
  const configuration = [
    ...new Set(title.match(/\b\d+(?:\.\d+)?\s*(?:GB|TB|GHz|kg|litres?|liters?)\b/gi) || []),
    ...new Set(color(title)),
  ].slice(0, 8);
  return {
    rejected,
    modelMatched,
    comparable,
    condition,
    configuration,
    requestedDetailsPresent:
      missing.filter((value) => value !== 'Condition' && !value.startsWith('Select ')).length === 0,
    reason: missing.length
      ? `Not confirmed: ${[...new Set(missing)].join(', ')}.`
      : 'Model and requested details appear in the listing title. Confirm the seller page.',
  };
}
export function closeAlternative(q: ShoppingQuery, title: string): boolean {
  const requested = source(q);
  if (q.category === 'Mobiles') {
    const samsung = requested.match(/galaxy\s*([safmz])\s*(\d+)/i);
    if (samsung) {
      const other = title.match(/galaxy\s*([safmz])\s*(\d+)/i);
      if (
        !other ||
        other[1].toLowerCase() !== samsung[1].toLowerCase() ||
        Math.abs(Number(other[2]) - Number(samsung[2])) > 2
      )
        return false;
    }
    const iphone = requested.match(/iphone\s*(\d+)/i);
    if (iphone) {
      const other = title.match(/iphone\s*(\d+)/i);
      if (!other || Math.abs(Number(other[1]) - Number(iphone[1])) > 2) return false;
    }
    if (tiers(requested) !== tiers(title)) return false;
  }
  if (q.category === 'Headphones') {
    const prefix = q.model.match(/^(WH|WF)[-\s]?\d/i)?.[1];
    if (prefix && !new RegExp(`\\b${prefix}[-\\s]?[a-z0-9]{2}`, 'i').test(title)) return false;
    if (/over[ -]?ear/i.test(requested) && /earbuds|in[ -]?ear|airpods/i.test(title)) return false;
  }
  if (q.category === 'Laptops') {
    const wanted = requested.match(/\b(?:core\s*)?i([3579])\b/i),
      actual = title.match(/\b(?:core\s*)?i([3579])\b/i);
    if (wanted && actual && wanted[1] !== actual[1]) return false;
    for (const role of ['ram', 'storage']) {
      const expected = wantedCapacity(q, role),
        shown = capacity(title, role);
      if (expected !== undefined && shown !== undefined && shown < expected) return false;
    }
  }
  return true;
}
export function alternativeSearch(q: ShoppingQuery, kind: string) {
  if (q.category === 'Mobiles') {
    const family = source(q).match(/galaxy\s*([safmz])\s*\d+/i)?.[1];
    if (family) return [q.brand, `Galaxy ${family.toUpperCase()}`, kind].filter(Boolean).join(' ');
    if (/iphone/i.test(source(q))) return [q.brand, 'iPhone', kind].filter(Boolean).join(' ');
  }
  return [q.brand, kind].filter(Boolean).join(' ');
}
