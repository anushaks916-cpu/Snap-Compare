import { Component, effect, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CATEGORIES, DraftProduct, Product } from '../../models/product';
import { ProductStore } from '../../services/product-store';
import { Modal } from '../modal/modal';
import { Icon } from '../icon/icon';
import { ProductArt } from '../product-art/product-art';
const FIELDS: Record<string, string[]> = {
  Mobiles: ['Storage', 'Color', 'Display', 'Battery'],
  Laptops: ['Processor', 'RAM', 'Storage', 'Screen size'],
  Headphones: ['Type', 'Color', 'Connection', 'Noise control'],
  'Home Appliances': ['Capacity', 'Color', 'Energy rating', 'Dimensions'],
  Shoes: ['Size', 'Color', 'Style', 'Material'],
  'Fashion & Accessories': ['Size', 'Color', 'Style', 'Material'],
  Other: ['Color', 'Size', 'Material', 'Other details'],
};
@Component({
  styleUrl: './confirm-product.scss',
  selector: 'app-confirm-product',
  imports: [FormsModule, Modal, Icon, ProductArt],
  templateUrl: './confirm-product.html',
})
export class ConfirmProduct {
  readonly store = inject(ProductStore);
  readonly categories = CATEGORIES;
  form: DraftProduct = { name: '', brand: '', model: '', variant: '', category: 'Mobiles' };
  specs: Product['specs'] = [];
  error = '';
  constructor() {
    effect(() => {
      const draft = this.store.draft();
      if (draft) {
        this.form = { ...draft };
        this.changeCategory();
        this.specs = this.specs.map((spec) => ({
          ...spec,
          value:
            draft.specs?.find(
              (suggestion) => suggestion.label.toLowerCase() === spec.label.toLowerCase(),
            )?.value || '',
        }));
        this.error = '';
      }
    });
  }
  changeCategory() {
    this.specs = (FIELDS[this.form.category] || FIELDS['Other']).map((label) => ({
      label,
      value: '',
    }));
  }
  get recognitionMessage() {
    switch (this.form.recognition) {
      case 'identified':
        return 'Gemini suggested these details. Check the model and variant carefully before confirming.';
      case 'partial':
        return 'We found some product details, but could not establish an exact match. Please correct or complete them.';
      case 'unidentified':
        return 'Product not identified. Try a clearer screenshot or add the details below.';
      case 'unavailable':
        return (
          this.form.recognitionMessage ||
          'Recognition is unavailable. You can enter details manually.'
        );
      default:
        return 'Enter your product details. Exact model and variant help you compare the right product.';
    }
  }
  submit() {
    if (!this.form.name.trim()) {
      this.error = 'Add a product name to continue.';
      return;
    }
    this.store.confirm(this.form, this.specs);
  }
}
