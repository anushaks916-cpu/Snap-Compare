import { computed, signal } from '@angular/core';
import { vi } from 'vitest';
import type { AccountUser } from '../services/auth';

// Test double only. Production always uses AuthService and the Firebase SDK.
export function createAuthStub() {
  const user = signal<AccountUser | null>(null);
  const account: AccountUser = {
    uid: 'test-user',
    name: 'Test Shopper',
    email: 'test@example.com',
    emailVerified: false,
  };
  return {
    user,
    signedIn: computed(() => !!user()),
    initials: computed(
      () =>
        user()
          ?.name.split(' ')
          .map((p) => p[0])
          .join('') || 'SC',
    ),
    loading: signal(false),
    message: signal(''),
    warning: signal(''),
    initializationError: signal(''),
    ready: Promise.resolve(),
    signIn: vi.fn(async (email: string, _password: string) => {
      user.set({ ...account, email });
    }),
    register: vi.fn(async (email: string, _password: string, name: string) => {
      user.set({ ...account, email, name });
    }),
    signInWithGoogle: vi.fn(async () => {
      user.set({ ...account, emailVerified: true });
    }),
    requestReset: vi.fn(async (_email: string) => {}),
    verifyResetCode: vi.fn(async (_code: string) => 'test@example.com'),
    resetPassword: vi.fn(async (_code: string, _password: string) => {}),
    applyEmailAction: vi.fn(async (_code: string) => {}),
    sendVerification: vi.fn(async () => {}),
    refreshUser: vi.fn(async () => {
      if (user()) user.update((value) => ({ ...value!, emailVerified: true }));
    }),
    updateName: vi.fn(async (name: string) => {
      user.update((value) => ({ ...value!, name }));
    }),
    signOut: vi.fn(async () => {
      user.set(null);
    }),
    getIdToken: vi.fn(async (): Promise<string | null> => (user() ? 'test-token' : null)),
  };
}
