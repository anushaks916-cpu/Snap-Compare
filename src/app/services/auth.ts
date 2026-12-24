import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type { User } from 'firebase/auth';
import { firebaseConfig } from '../config/firebase';

export interface AccountUser {
  uid: string;
  name: string;
  email: string;
  emailVerified: boolean;
}

export function safeReturnUrl(value: string | null): string {
  return value && ['/', '/account', '/saved', '/history'].includes(value) ? value : '/account';
}

export function authError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/user-disabled':
      return 'Unable to sign in with those details. Check your email and password or reset your password.';
    case 'auth/email-already-in-use':
      return 'Unable to create this account. Try signing in or resetting your password.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password that meets the account requirements.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a little before trying again.';
    case 'auth/network-request-failed':
      return 'Connection interrupted. Check your internet and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in was cancelled. You can try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This website domain has not been authorized for Firebase sign-in yet.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'This sign-in method is not enabled yet. Please try again later.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This email link is invalid, expired, or already used. Please request a new one.';
    case 'auth/account-exists-with-different-credential':
      return 'Use the sign-in method you originally used for this account.';
    default:
      return 'We could not complete that request. Please try again.';
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly destroy = inject(DestroyRef);
  private readonly session = signal<AccountUser | null>(null);
  readonly user = this.session.asReadonly();
  readonly signedIn = computed(() => !!this.user());
  readonly initials = computed(
    () =>
      this.user()
        ?.name.trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() || 'SC',
  );
  readonly loading = signal(true);
  readonly message = signal('');
  readonly warning = signal('');
  readonly initializationError = signal('');
  private readonly context = this.initialize();
  readonly ready = this.context
    .then(() => undefined)
    .catch((error) => {
      this.initializationError.set(authError(error));
    })
    .finally(() => this.loading.set(false));

  private async initialize() {
    const [appApi, api] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const app =
      appApi.getApps().find((app) => app.name === 'snapcompare') ||
      appApi.initializeApp(firebaseConfig, 'snapcompare');
    const auth = api.getAuth(app);
    const unsubscribe = api.onAuthStateChanged(auth, (user) => this.publish(user));
    this.destroy.onDestroy(unsubscribe);
    await auth.authStateReady();
    this.publish(auth.currentUser);
    return { api, auth };
  }
  private publish(user: User | null) {
    this.session.set(
      user
        ? {
            uid: user.uid,
            name: user.displayName || 'SnapCompare shopper',
            email: user.email || '',
            emailVerified: user.emailVerified,
          }
        : null,
    );
  }
  async signIn(email: string, password: string) {
    const { api, auth } = await this.context;
    const result = await api.signInWithEmailAndPassword(auth, email.trim(), password);
    this.publish(result.user);
    this.warning.set('');
    this.message.set('Welcome back. You’re signed in.');
  }
  async signInWithGoogle() {
    const { api, auth } = await this.context;
    const provider = new api.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await api.signInWithPopup(auth, provider);
    this.publish(result.user);
    this.warning.set('');
    this.message.set('You’re signed in with Google.');
  }
  async register(email: string, password: string, name: string) {
    const { api, auth } = await this.context;
    const { user } = await api.createUserWithEmailAndPassword(auth, email.trim(), password);
    this.warning.set('');
    try {
      await api.updateProfile(user, { displayName: name.trim() });
    } catch {
      this.warning.set(
        'Your account was created, but your display name could not be saved. You can edit it on this page.',
      );
    }
    this.publish(user);
    try {
      await api.sendEmailVerification(user);
      this.message.set('Account created. Check your inbox to verify your email address.');
    } catch {
      this.message.set('Your account was created.');
      this.warning.update((value) =>
        [
          value,
          'The verification email could not be sent. Use “Send verification email” to try again.',
        ]
          .filter(Boolean)
          .join(' '),
      );
    }
  }
  async requestReset(email: string) {
    const { api, auth } = await this.context;
    try {
      await api.sendPasswordResetEmail(auth, email.trim());
    } catch (error) {
      if ((error as { code?: string })?.code !== 'auth/user-not-found') throw error;
    }
  }
  async verifyResetCode(code: string) {
    const { api, auth } = await this.context;
    return api.verifyPasswordResetCode(auth, code);
  }
  async resetPassword(code: string, password: string) {
    const { api, auth } = await this.context;
    await api.confirmPasswordReset(auth, code, password);
  }
  async applyEmailAction(code: string) {
    const { api, auth } = await this.context;
    await api.applyActionCode(auth, code);
    if (auth.currentUser) {
      await api.reload(auth.currentUser);
      this.publish(auth.currentUser);
    }
  }
  async sendVerification() {
    const { api, auth } = await this.context;
    if (!auth.currentUser) throw new Error('Not signed in');
    await api.sendEmailVerification(auth.currentUser);
    this.message.set('Verification email sent. Check your inbox and spam folder.');
  }
  async refreshUser() {
    const { api, auth } = await this.context;
    if (auth.currentUser) {
      await api.reload(auth.currentUser);
      this.publish(auth.currentUser);
      this.message.set(
        auth.currentUser.emailVerified
          ? 'Your email is verified.'
          : 'Your email is not verified yet. Open the link in your verification email, then check again.',
      );
    }
  }
  async updateName(name: string) {
    const { api, auth } = await this.context;
    if (!auth.currentUser) throw new Error('Not signed in');
    await api.updateProfile(auth.currentUser, { displayName: name.trim() });
    this.publish(auth.currentUser);
    this.message.set('Display name updated.');
  }
  async signOut() {
    const { api, auth } = await this.context;
    await api.signOut(auth);
    this.publish(null);
    this.message.set('');
    this.warning.set('');
  }
  // The future backend must verify this ID token with Firebase Admin SDK on every protected request.
  async getIdToken() {
    const { auth } = await this.context;
    return auth.currentUser ? auth.currentUser.getIdToken() : null;
  }
}
