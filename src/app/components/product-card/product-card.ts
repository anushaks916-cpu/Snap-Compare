import { Component, inject, input } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { Product } from '../../models/product';
import { ProductStore } from '../../services/product-store';
import { ProductArt } from '../product-art/product-art';
import { Icon } from '../icon/icon';
@Component({
  styleUrl: './product-card.scss',
  selector: 'app-product-card',
  imports: [CurrencyPipe, ProductArt, Icon],
  templateUrl: './product-card.html',
})
export class ProductCard {
  readonly product = input.required<Product>();
  readonly store = inject(ProductStore);
}
