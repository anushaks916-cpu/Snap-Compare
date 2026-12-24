import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth';

export const accountGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  return (
    auth.signedIn() || router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } })
  );
};
