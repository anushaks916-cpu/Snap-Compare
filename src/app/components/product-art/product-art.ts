import { Component, input } from '@angular/core';
@Component({
  selector: 'app-product-art',
  templateUrl: './product-art.html',
  styleUrl: './product-art.scss',
})
export class ProductArt {
  readonly kind = input('phone');
  readonly image = input<string>();
  readonly name = input('Product');
  imageFailed = false;
}
