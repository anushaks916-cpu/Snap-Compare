import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { UploadPanel } from '../../components/upload-panel/upload-panel';
import { ProductArt } from '../../components/product-art/product-art';
import { ProductCard } from '../../components/product-card/product-card';
import { ProductStore } from '../../services/product-store';
@Component({
  styleUrls: ['./home.scss', './home.responsive.scss'],
  selector: 'app-home',
  imports: [RouterLink, Icon, UploadPanel, ProductArt, ProductCard],
  templateUrl: './home.html',
})
export class Home {
  readonly store = inject(ProductStore);
  readonly categories = [
    { name: 'Mobiles', detail: 'Find your next upgrade', art: 'phone' },
    { name: 'Laptops', detail: 'More power. Better value.', art: 'laptop' },
    { name: 'Headphones', detail: 'Tune into a better deal', art: 'headphones' },
    { name: 'Home Appliances', detail: 'Make home work smarter', art: 'appliance' },
  ] as const;
}
