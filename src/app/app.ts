import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { Header } from './components/header/header';
import { ConfirmProduct } from './components/confirm-product/confirm-product';
import { ProductInsights } from './components/product-insights/product-insights';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, Header, ConfirmProduct, ProductInsights],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {}
