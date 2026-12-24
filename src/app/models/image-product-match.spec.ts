import { categoryFromTitle, explicitProductDetails } from './product-category';
import { describe, it, expect } from 'vitest';
import { relatedImageListing } from './image-product-match';
import { SAMPLE_PRODUCTS } from '../data/sample-products';

describe('Cross-retailer image price candidates', () => {
  const selected = { title: 'playR x UP Yoddha Hoodie for Men – Breathable, Lightweight', retailer: 'playR', url: 'https://playr.in/products/up-yoddha' };
  const product = { ...SAMPLE_PRODUCTS[0], model: '', variant: '', specs: [], selectedCandidate: selected };
  const amazon = { title: 'Buy playR x UP Yoddha Hoodie for Men – Breathable', retailer: 'Amazon.in', url: 'https://www.amazon.in/dp/B012345678' };
  it('groups the photographed named product across retailers and translated titles', () => {
    expect(relatedImageListing(product, amazon)).toBe(true);
    expect(relatedImageListing(product, { ...amazon, title: 'playR x UP Yoddha एच डी हुडी, नीला, XS : Amazon ...' })).toBe(true);
  });
  it('matches the same retailers when a translated listing is selected first', () => {
    const translated = { ...amazon, title: 'playR x UP Yoddha हुडी नीला : Amazon' };
    expect(relatedImageListing({ ...product, selectedCandidate: translated }, selected)).toBe(true);
    expect(relatedImageListing({ ...product, selectedCandidate: translated }, amazon)).toBe(true);
  });
  it('does not group unrelated hoodies or conflicting explicit sizes', () => {
    expect(relatedImageListing(product, { ...amazon, title: 'Vastra Savvy Graphic Print Hoodie' })).toBe(false);
    expect(relatedImageListing(product, { ...amazon, title: 'playR x Bengal Warriors Hoodie' })).toBe(false);
    expect(relatedImageListing({ ...product, specs: [{ label: 'Size', value: 'M' }] }, { ...amazon, title: amazon.title + ' XS' })).toBe(false);
    expect(relatedImageListing({ ...product, selectedCandidate: { ...selected, title: 'Navy blue hoodie' } }, { ...amazon, title: 'Navy blue hoodie' })).toBe(false);
  });
  it('rejects different garments and explicit colours while retaining missing-title details', () => {
    expect(relatedImageListing(product, { ...amazon, title: 'playR x UP Yoddha T-shirt for Men' })).toBe(false);
    expect(relatedImageListing(product, { ...amazon, title: 'playR x UP Yoddha Jacket' })).toBe(false);
    const blue = { ...product, specs: [{ label: 'Color', value: 'Navy blue' }] };
    expect(relatedImageListing(blue, { ...amazon, title: amazon.title + ' Red' })).toBe(false);
    expect(relatedImageListing(blue, { ...amazon, title: amazon.title + ' Blue' })).toBe(true);
    expect(relatedImageListing(blue, amazon)).toBe(true);
  });
  it('rejects accessories and model-number extensions', () => {
    expect(relatedImageListing(product, { ...amazon, title: 'playR x UP Yoddha Hoodie replacement cover' })).toBe(false);
    const model = { ...product, model: 'YP12' };
    expect(relatedImageListing(model, { ...amazon, title: amazon.title + ' YP123' })).toBe(false);
    expect(relatedImageListing(model, { ...amazon, title: amazon.title + ' YP12' })).toBe(true);
  });
  it('does not highlight a selected listing with an explicitly conflicting size', () => {
    expect(relatedImageListing({ ...product, specs: [{ label: 'Size', value: 'M' }] }, { ...selected, title: selected.title + ' XS' })).toBe(false);
  });
  it('keeps OnePlus memory variants separate even when the product name matches', () => {
    const selected = { title: 'OnePlus N6 | 4GB+128GB | Midnight Green', retailer: 'OnePlus', url: 'https://example.com/products/n6' };
    const phone = { ...product, model: 'N6', selectedCandidate: selected };
    expect(relatedImageListing(phone, { ...amazon, title: 'OnePlus N6 8GB+256GB Midnight Green' })).toBe(false);
    expect(relatedImageListing(phone, { ...amazon, title: 'OnePlus N6 4GB+128GB Midnight Green' })).toBe(true);
    expect(relatedImageListing(phone, { ...amazon, title: 'OnePlus N6 128 GB, 6 GB RAM, Midnight Green' })).toBe(false);
    expect(relatedImageListing(phone, { ...amazon, title: 'OnePlus N6 4 GB RAM, 128 GB Storage, Midnight Green' })).toBe(true);
    expect(relatedImageListing(phone, { ...amazon, title: 'OnePlus N6 4GB+128GB Fresh Mint' })).toBe(false);
  });
});


describe('Haier appliance image selections', () => {
  const title = 'Haier 8 kg 5 Star Powered by AI-DBT with PuriSteam, 525mm Super Drum, Inverter Motor with In-Built Heater Fully Automatic Front Load Washer (HW80-IM12929C';
  it('preserves the SKU at the end of a long title and groups shorter retailer titles', () => {
    const category = categoryFromTitle(title);
    expect(category).toBe('Home Appliances');
    const details = explicitProductDetails(title, category);
    expect(details.model).toBe('HW80-IM12929C');
    expect(details.specs).toEqual([{ label: 'Capacity', value: '8 kg' }]);
    const selectedCandidate = { title, retailer: 'Store', url: 'https://store.example/products/washer' };
    const product = { ...SAMPLE_PRODUCTS[0], category, brand: 'Haier', variant: '', ...details, selectedCandidate };
    const candidate = { title: 'Haier HW80-IM12929C 8kg Front Load Washing Machine', retailer: 'Other', url: 'https://other.example/products/washer' };
    expect(relatedImageListing(product, candidate)).toBe(true);
    expect(relatedImageListing(product, { ...candidate, title: candidate.title.replace('IM12929C', 'IM12929CS') })).toBe(false);
    expect(relatedImageListing(product, { ...candidate, title: candidate.title.replace('8kg', '9kg') })).toBe(false);
  });
});
