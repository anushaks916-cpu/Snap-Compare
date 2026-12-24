import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { ProductStore } from '../../services/product-store';
import { ProductCard } from '../../components/product-card/product-card';
import { Icon } from '../../components/icon/icon';
@Component({
  styleUrls: ['./collection.scss', './collection-sync.scss'],
  selector: 'app-collection',
  imports: [RouterLink, ProductCard, Icon],
  templateUrl: './collection.html',
})
export class Collection {
  readonly store = inject(ProductStore);
  private readonly data = toSignal(inject(ActivatedRoute).data);
  readonly isSaved = computed(() => this.data()?.['kind'] === 'saved');
  readonly filter = signal('');
  readonly items = computed(() =>
    (this.isSaved() ? this.store.saved() : this.store.history()).filter((p) =>
      !p.demo && `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(this.filter().toLowerCase()),
    ),
  );
  readonly clearConfirm = signal(false);
  readonly importDismissed = signal(false);
}
