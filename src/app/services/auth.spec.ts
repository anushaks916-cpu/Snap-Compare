import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService, authError } from './auth';

const sdk = vi.hoisted(() => {
  const user = {
    uid: 'firebase-user',
    displayName: 'Firebase Shopper',
    email: 'user@example.com',
    emailVerified: false,
    getIdToken: vi.fn().mockResolvedValue('firebase-id-token'),
  };
  const auth = {
    currentUser: null as typeof user | null,
    authStateReady: vi.fn().mockResolvedValue(undefined),
  };
  return {
    user,
    auth,
    initializeApp: vi.fn(() => ({ name: 'snapcompare' })),
    getApps: vi.fn(() => []),
    getAuth: vi.fn(() => auth),
    unsubscribe: vi.fn(),
    onAuthStateChanged: vi.fn(),
    signInWithEmailAndPassword: vi.fn(),
    signInWithPopup: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    updateProfile: vi.fn(),
    sendEmailVerification: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    verifyPasswordResetCode: vi.fn(),
    confirmPasswordReset: vi.fn(),
    applyActionCode: vi.fn(),
    reload: vi.fn(),
    signOut: vi.fn(),
    parameters: vi.fn(),
  };
});
vi.mock('firebase/app', () => ({ getApps: sdk.getApps, initializeApp: sdk.initializeApp }));
vi.mock('firebase/auth', () => ({
  getAuth: sdk.getAuth,
  onAuthStateChanged: sdk.onAuthStateChanged,
  signInWithEmailAndPassword: sdk.signInWithEmailAndPassword,
  signInWithPopup: sdk.signInWithPopup,
  GoogleAuthProvider: class {
    setCustomParameters(value: unknown) {
      sdk.parameters(value);
    }
  },
  createUserWithEmailAndPassword: sdk.createUserWithEmailAndPassword,
  updateProfile: sdk.updateProfile,
  sendEmailVerification: sdk.sendEmailVerification,
  sendPasswordResetEmail: sdk.sendPasswordResetEmail,
  verifyPasswordResetCode: sdk.verifyPasswordResetCode,
  confirmPasswordReset: sdk.confirmPasswordReset,
  applyActionCode: sdk.applyActionCode,
  reload: sdk.reload,
  signOut: sdk.signOut,
}));

describe('Firebase authentication service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdk.auth.currentUser = null;
    sdk.user.displayName = 'Firebase Shopper';
    sdk.user.emailVerified = false;
    sdk.onAuthStateChanged.mockImplementation((_auth, callback) => {
      callback(sdk.auth.currentUser);
      return sdk.unsubscribe;
    });
    sdk.signInWithEmailAndPassword.mockImplementation(async () => {
      sdk.auth.currentUser = sdk.user;
      return { user: sdk.user };
    });
    sdk.signInWithPopup.mockResolvedValue({ user: sdk.user });
    sdk.createUserWithEmailAndPassword.mockImplementation(async () => {
      sdk.auth.currentUser = sdk.user;
      return { user: sdk.user };
    });
    sdk.updateProfile.mockImplementation(async (_user, value) => {
      sdk.user.displayName = value.displayName;
    });
    sdk.sendEmailVerification.mockResolvedValue(undefined);
    sdk.sendPasswordResetEmail.mockResolvedValue(undefined);
    sdk.verifyPasswordResetCode.mockResolvedValue('user@example.com');
    sdk.confirmPasswordReset.mockResolvedValue(undefined);
    sdk.signOut.mockImplementation(async () => {
      sdk.auth.currentUser = null;
    });
    sdk.reload.mockResolvedValue(undefined);
    sdk.applyActionCode.mockResolvedValue(undefined);
    TestBed.configureTestingModule({});
  });
  async function service() {
    const auth = TestBed.inject(AuthService);
    await auth.ready;
    return auth;
  }

  it('restores the Firebase identity before finishing initialization', async () => {
    sdk.auth.currentUser = sdk.user;
    const auth = await service();
    expect(auth.loading()).toBe(false);
    expect(auth.user()?.uid).toBe('firebase-user');
    expect(auth.signedIn()).toBe(true);
    expect(sdk.initializeApp).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'snapcompare-anusha-261112' }),
      'snapcompare',
    );
  });
  it('delegates credentials to Firebase and does not create a session on rejected login', async () => {
    const auth = await service();
    sdk.signInWithEmailAndPassword.mockRejectedValueOnce({ code: 'auth/invalid-credential' });
    await expect(auth.signIn('user@example.com', 'incorrect')).rejects.toEqual({
      code: 'auth/invalid-credential',
    });
    expect(auth.signedIn()).toBe(false);
    await auth.signIn(' user@example.com ', 'correct-password');
    expect(sdk.signInWithEmailAndPassword).toHaveBeenLastCalledWith(
      sdk.auth,
      'user@example.com',
      'correct-password',
    );
    expect(auth.user()?.email).toBe('user@example.com');
    expect(await auth.getIdToken()).toBe('firebase-id-token');
  });
  it('keeps a created account signed in if the verification email fails', async () => {
    const auth = await service();
    sdk.sendEmailVerification.mockRejectedValueOnce({ code: 'auth/too-many-requests' });
    await auth.register('user@example.com', 'strong-password', 'New Shopper');
    expect(sdk.createUserWithEmailAndPassword).toHaveBeenCalledWith(
      sdk.auth,
      'user@example.com',
      'strong-password',
    );
    expect(auth.user()?.name).toBe('New Shopper');
    expect(auth.warning()).toContain('verification email could not be sent');
    expect(auth.signedIn()).toBe(true);
  });
  it('uses Firebase for Google sign in and signs out without retaining a local identity', async () => {
    const auth = await service();
    await auth.signInWithGoogle();
    expect(sdk.signInWithPopup).toHaveBeenCalled();
    expect(sdk.parameters).toHaveBeenCalledWith({ prompt: 'select_account' });
    expect(auth.signedIn()).toBe(true);
    await auth.signOut();
    expect(sdk.signOut).toHaveBeenCalledWith(sdk.auth);
    expect(auth.user()).toBeNull();
    expect(await auth.getIdToken()).toBeNull();
  });
  it('keeps reset requests account-neutral and passes one-use codes to Firebase', async () => {
    const auth = await service();
    sdk.sendPasswordResetEmail.mockRejectedValueOnce({ code: 'auth/user-not-found' });
    await expect(auth.requestReset('missing@example.com')).resolves.toBeUndefined();
    expect(auth.signedIn()).toBe(false);
    expect(await auth.verifyResetCode('one-use-code')).toBe('user@example.com');
    await auth.resetPassword('one-use-code', 'new-password');
    expect(sdk.confirmPasswordReset).toHaveBeenCalledWith(sdk.auth, 'one-use-code', 'new-password');
    sdk.confirmPasswordReset.mockRejectedValueOnce({ code: 'auth/expired-action-code' });
    await expect(auth.resetPassword('used-code', 'new-password')).rejects.toEqual({
      code: 'auth/expired-action-code',
    });
  });
  it('applies verification links and refreshes the account state from Firebase', async () => {
    sdk.auth.currentUser = sdk.user;
    const auth = await service();
    sdk.reload.mockImplementation(async () => {
      sdk.user.emailVerified = true;
    });
    await auth.applyEmailAction('verify-code');
    expect(sdk.applyActionCode).toHaveBeenCalledWith(sdk.auth, 'verify-code');
    expect(auth.user()?.emailVerified).toBe(true);
  });
  it('shows safe error messages without leaking raw provider responses', () => {
    expect(authError({ code: 'auth/invalid-credential', message: 'secret password' })).toBe(
      authError({ code: 'auth/user-not-found' }),
    );
    expect(authError({ message: 'secret password' })).not.toContain('secret');
  });
});
