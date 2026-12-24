import { Component, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule, NgForm } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { AuthService, authError, safeReturnUrl } from '../../services/auth';

@Component({
  selector: 'app-auth',
  imports: [FormsModule, RouterLink, Icon],
  templateUrl: './auth.html',
  styleUrls: ['./auth.scss', './auth-form.scss'],
})
export class Auth {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);
  private readonly params = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  get mode(): 'login' | 'signup' | 'reset' | 'new-password' | 'action' {
    return this.route.snapshot.data['mode'] === 'action' &&
      this.params().get('mode') === 'resetPassword'
      ? 'new-password'
      : this.route.snapshot.data['mode'];
  }
  get isNewPassword() {
    return this.mode === 'new-password';
  }
  get needsConfirmation() {
    return this.mode === 'signup' || this.isNewPassword;
  }
  get returnUrl() {
    return safeReturnUrl(this.params().get('returnUrl'));
  }
  private get code() {
    return this.params().get('oobCode') || '';
  }
  readonly showPassword = signal(false);
  readonly completed = signal(false);
  readonly busy = signal(false);
  readonly codeValid = signal(false);
  readonly error = signal('');
  name = '';
  email = '';
  password = '';
  confirmation = '';
  readonly benefits = [
    {
      icon: 'heart',
      title: 'A place for your good finds',
      text: 'A personal account for your shopping journey.',
    },
    {
      icon: 'history',
      title: 'Pick up where you left off',
      text: 'Keep your next shopping decision within reach.',
    },
    {
      icon: 'shield',
      title: 'Browse on your terms',
      text: 'Discover and compare without an account, too.',
    },
  ];
  constructor() {
    let lastAction = '';
    effect(() => {
      const code = this.code,
        mode = this.mode,
        key = `${mode}:${code}`;
      if ((!this.isNewPassword && mode !== 'action') || key === lastAction) return;
      lastAction = key;
      untracked(() => {
        this.completed.set(false);
        this.busy.set(false);
        this.codeValid.set(false);
        this.error.set('');
        void this.prepareEmailAction(code, mode);
      });
    });
  }
  private async prepareEmailAction(code: string, mode: string) {
    if (!code || (mode === 'action' && this.params().get('mode') !== 'verifyEmail')) {
      this.error.set('This email link is invalid or missing. Request a new link to continue.');
      return;
    }
    this.busy.set(true);
    try {
      if (mode === 'new-password') {
        const email = await this.auth.verifyResetCode(code);
        if (this.code !== code || this.mode !== mode) return;
        this.email = email;
        this.codeValid.set(true);
      } else {
        await this.auth.applyEmailAction(code);
        if (this.code !== code || this.mode !== mode) return;
        this.completed.set(true);
      }
    } catch (error) {
      if (this.code === code && this.mode === mode) this.error.set(authError(error));
    } finally {
      if (this.code === code && this.mode === mode) this.busy.set(false);
    }
  }
  async google() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.signInWithGoogle();
      await this.router.navigateByUrl(this.returnUrl);
    } catch (error) {
      this.error.set(authError(error));
    } finally {
      this.busy.set(false);
    }
  }
  async submit(form: NgForm) {
    if (this.busy()) return;
    this.error.set('');
    if (form.invalid || (this.mode === 'signup' && !this.name.trim())) {
      form.control.markAllAsTouched();
      this.error.set('Check the highlighted fields and try again.');
      return;
    }
    if (this.needsConfirmation && this.password !== this.confirmation) {
      this.error.set('Your passwords do not match.');
      return;
    }
    if (this.isNewPassword && !this.codeValid()) {
      this.error.set('Please open a valid password reset link from your email.');
      return;
    }
    this.busy.set(true);
    try {
      if (this.mode === 'reset') {
        await this.auth.requestReset(this.email);
        this.completed.set(true);
      } else if (this.isNewPassword) {
        await this.auth.resetPassword(this.code, this.password);
        this.completed.set(true);
      } else {
        if (this.mode === 'signup') await this.auth.register(this.email, this.password, this.name);
        else await this.auth.signIn(this.email, this.password);
        await this.router.navigateByUrl(this.returnUrl);
      }
    } catch (error) {
      this.error.set(authError(error));
    } finally {
      this.password = '';
      this.confirmation = '';
      this.busy.set(false);
    }
  }
}
