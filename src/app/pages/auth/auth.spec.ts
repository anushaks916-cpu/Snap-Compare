import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { AuthService, safeReturnUrl } from '../../services/auth';
import { createAuthStub } from '../../testing/auth-stub';
import { SavedProductsApi } from '../../services/saved-products-api';
import { createSavedApiStub } from '../../testing/saved-api-stub';

describe('Firebase account UI flows', () => {
  let auth: ReturnType<typeof createAuthStub>;
  beforeEach(async () => {
    localStorage.clear();
    auth = createAuthStub();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: auth },
        { provide: SavedProductsApi, useValue: createSavedApiStub() },
      ],
    }).compileComponents();
  });
  async function open(url: string) {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    await fixture.whenStable();
    return { fixture, router, element: fixture.nativeElement as HTMLElement };
  }
  async function submit(fixture: Awaited<ReturnType<typeof open>>['fixture']) {
    fixture.nativeElement
      .querySelector('app-auth form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
  }
  async function fill(
    fixture: Awaited<ReturnType<typeof open>>['fixture'],
    selector: string,
    value: string,
  ) {
    const input = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  it('keeps browsing public and sends account visitors to sign in', async () => {
    const { fixture, router, element } = await open('/saved');
    expect(element.querySelector('app-collection')).not.toBeNull();
    await router.navigateByUrl('/account');
    await fixture.whenStable();
    expect(router.url).toBe('/login?returnUrl=%2Faccount');
    expect(element.querySelector('.google-button')).not.toBeNull();
  });
  it('validates sign in, forwards credentials to Firebase, then signs out', async () => {
    const { fixture, router, element } = await open('/login');
    await submit(fixture);
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Enter a valid email address.');
    await fill(fixture, '#auth-email', 'test@example.com');
    await fill(fixture, '#auth-password', 'test-password-123');
    await submit(fixture);
    expect(auth.signIn).toHaveBeenCalledWith('test@example.com', 'test-password-123');
    expect(router.url).toBe('/account');
    expect(Object.values(localStorage).join('')).not.toContain('test-password-123');
    (element.querySelector('.signout-area button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(auth.signOut).toHaveBeenCalled();
    expect(router.url).toBe('/');
  });
  it('shows authentication errors without starting a session', async () => {
    auth.signIn.mockRejectedValueOnce({ code: 'auth/invalid-credential' });
    const { fixture, element } = await open('/login');
    await fill(fixture, '#auth-email', 'test@example.com');
    await fill(fixture, '#auth-password', 'wrong');
    await submit(fixture);
    expect(auth.signedIn()).toBe(false);
    expect(element.textContent).toContain('Unable to sign in with those details');
    expect((element.querySelector('#auth-password') as HTMLInputElement).value).toBe('');
  });
  it('checks password confirmation before registering and can update a profile', async () => {
    const { fixture, router, element } = await open('/signup');
    await fill(fixture, '#auth-name', 'Test Shopper');
    await fill(fixture, '#auth-email', 'test@example.com');
    await fill(fixture, '#auth-password', 'test-password-123');
    await fill(fixture, '#auth-confirm', 'different123');
    await submit(fixture);
    expect(auth.register).not.toHaveBeenCalled();
    expect(element.textContent).toContain('Your passwords do not match.');
    await fill(fixture, '#auth-confirm', 'test-password-123');
    await submit(fixture);
    expect(router.url).toBe('/account');
    expect(auth.register).toHaveBeenCalledWith(
      'test@example.com',
      'test-password-123',
      'Test Shopper',
    );
    (element.querySelector('.profile-details > button') as HTMLButtonElement).click();
    await fixture.whenStable();
    await fill(fixture, '.profile-field input', 'Taylor Shopper');
    element
      .querySelector('app-account form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();
    expect(auth.updateName).toHaveBeenCalledWith('Taylor Shopper');
    (element.querySelector('.verification-panel .outline-button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(auth.sendVerification).toHaveBeenCalled();
  });
  it('requests reset email and requires a valid reset link before changing passwords', async () => {
    const { fixture, router, element } = await open('/forgot-password');
    await fill(fixture, '#auth-email', 'test@example.com');
    await submit(fixture);
    expect(auth.requestReset).toHaveBeenCalledWith('test@example.com');
    expect(element.textContent).toContain('If an eligible account exists');
    await router.navigateByUrl('/reset-password');
    await fixture.whenStable();
    expect(element.querySelector('#auth-password')).toBeNull();
    expect(auth.resetPassword).not.toHaveBeenCalled();
    await router.navigateByUrl('/reset-password?oobCode=valid-code');
    await fixture.whenStable();
    expect(auth.verifyResetCode).toHaveBeenCalledWith('valid-code');
    await fill(fixture, '#auth-password', 'new-password-123');
    await fill(fixture, '#auth-confirm', 'new-password-123');
    await submit(fixture);
    expect(auth.resetPassword).toHaveBeenCalledWith('valid-code', 'new-password-123');
    expect(element.textContent).toContain('Your password has been updated.');
  });
  it('rejects expired links and handles email verification links', async () => {
    auth.verifyResetCode.mockRejectedValueOnce({ code: 'auth/expired-action-code' });
    const { fixture, router, element } = await open('/reset-password?oobCode=expired');
    expect(element.textContent).toContain('invalid, expired, or already used');
    expect(element.querySelector('form')).toBeNull();
    await router.navigateByUrl('/auth/action?mode=verifyEmail&oobCode=verify-code');
    await fixture.whenStable();
    expect(auth.applyEmailAction).toHaveBeenCalledWith('verify-code');
    expect(element.textContent).toContain('Your email is verified.');
  });
  it('supports Google sign in and restricts return destinations to local pages', async () => {
    const { fixture, router, element } = await open('/login?returnUrl=%2Fsaved');
    (element.querySelector('.google-button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(auth.signInWithGoogle).toHaveBeenCalled();
    expect(router.url).toBe('/saved');
    expect(safeReturnUrl('https://example.com')).toBe('/account');
    expect(safeReturnUrl('//example.com')).toBe('/account');
  });
});
