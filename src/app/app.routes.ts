import { Routes } from '@angular/router';
import { accountGuard } from './guards/account.guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/home/home').then((m) => m.Home),
    title: 'SnapCompare · Discover. Compare. Save.',
  },
  {
    path: 'history',
    loadComponent: () => import('./pages/collection/collection').then((m) => m.Collection),
    data: { kind: 'history' },
    title: 'Your history · SnapCompare',
  },
  {
    path: 'saved',
    loadComponent: () => import('./pages/collection/collection').then((m) => m.Collection),
    data: { kind: 'saved' },
    title: 'Saved products · SnapCompare',
  },
  {
    path: 'login',
    loadComponent: () => import('./pages/auth/auth').then((m) => m.Auth),
    data: { mode: 'login' },
    title: 'Sign in · SnapCompare',
  },
  {
    path: 'signup',
    loadComponent: () => import('./pages/auth/auth').then((m) => m.Auth),
    data: { mode: 'signup' },
    title: 'Create account · SnapCompare',
  },
  {
    path: 'forgot-password',
    loadComponent: () => import('./pages/auth/auth').then((m) => m.Auth),
    data: { mode: 'reset' },
    title: 'Reset password · SnapCompare',
  },
  {
    path: 'reset-password',
    loadComponent: () => import('./pages/auth/auth').then((m) => m.Auth),
    data: { mode: 'new-password' },
    title: 'Choose a new password · SnapCompare',
  },
  {
    path: 'account',
    loadComponent: () => import('./pages/account/account').then((m) => m.Account),
    canActivate: [accountGuard],
    title: 'Your account · SnapCompare',
  },
  {
    path: 'auth/action',
    loadComponent: () => import('./pages/auth/auth').then((m) => m.Auth),
    data: { mode: 'action' },
    title: 'Email action · SnapCompare',
  },
  { path: '**', redirectTo: '' },
];
