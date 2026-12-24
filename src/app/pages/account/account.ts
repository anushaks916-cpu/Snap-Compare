import { Component, inject, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService, authError } from '../../services/auth';
import { ProductStore } from '../../services/product-store';
import { Icon } from '../../components/icon/icon';
@Component({
  selector: 'app-account',
  imports: [FormsModule, RouterLink, Icon],
  templateUrl: './account.html',
  styleUrls: ['./account.scss', './account-security.scss'],
})
export class Account {
  readonly auth = inject(AuthService);
  readonly products = inject(ProductStore);
  private readonly router = inject(Router);
  name = this.auth.user()?.name || '';
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  async save(form: NgForm) {
    if (form.invalid || !this.name.trim()) {
      form.control.markAllAsTouched();
      return;
    }
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.updateName(this.name);
      this.editing.set(false);
    } catch (error) {
      this.error.set(authError(error));
    } finally {
      this.busy.set(false);
    }
  }
  cancel() {
    this.name = this.auth.user()?.name || '';
    this.editing.set(false);
  }
  async signOut() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.signOut();
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.error.set(authError(error));
    } finally {
      this.busy.set(false);
    }
  }
  async verifyEmail() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.sendVerification();
    } catch (error) {
      this.error.set(authError(error));
    } finally {
      this.busy.set(false);
    }
  }
  async refreshEmail() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.refreshUser();
    } catch (error) {
      this.error.set(authError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
