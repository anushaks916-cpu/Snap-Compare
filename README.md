# ProductCompare

SnapCompare is a responsive Angular shopping interface inspired by the supplied design.

## SnapCompare UI

- `/`: discovery page with drag-and-drop image upload, product search and categories.
- `/history`: account-based browsing history with synced image previews, filtering and delete controls.
- `/saved`: account saved products with filtering, refresh, removal and explicit guest import; guests keep local saves.
- `/login` and `/signup`: Firebase email/password and Google sign-in, with validation and show/hide password.
- `/forgot-password` and `/reset-password`: password recovery email and code-validated password reset.
- `/auth/action`: custom email verification/reset handler, if configured in Firebase email templates.
- `/account`: profile editing, verification email, verification refresh and sign-out. Guests are redirected to sign-in; product browsing stays public.
- `src/app/components`: shared header, upload panel, product cards, product illustrations, icons, accessible native dialog, confirmation form, price chart and Product Insights popup.
- `src/app/services/product-store.ts`: account-scoped signals, history syncing and guest saved-product browser storage.
- `src/app/models/product.ts`: shared product interfaces.
- `src/app/data/sample-products.ts`: explicitly labeled illustrative data, isolated from user-entered products.
- Each component and page keeps its scoped styles in matching `.scss` files beside its TypeScript and template. Home and Product Insights have additional scoped stylesheets for responsive rules and insight sections.
- `src/app/_design-system.scss`: shared tokens, resets and reusable utilities only.

Run `npm start` and open `http://localhost:4200`. Run `npm test -- --watch=false` for the UI workflow tests and `npm run build` for the production build.

Product discovery uses Gemini recognition and SerpApi image/shopping search when configured. Uploaded photos open Product Insights directly. Price charts use actual observed or provider-supplied history; unavailable data stays empty.

Guest saved metadata persists in this browser. Signed-in saves and browsing history use the Express/MongoDB API; history includes compact uploaded image previews, while saved-product payloads exclude images. Original uploads remain in memory.

## Firebase Authentication

The app uses the separate Firebase project **snapcompare-anusha-261112** (SnapCompare), with the Web app configuration in `src/app/config/firebase.ts`. Firebase Web configuration is public project identification, not an Admin SDK credential. The `.firebaserc` file selects this project; `firebase.json` configures email/password and Google authentication. No Hosting, database, or billable backend resources are deployed by this setup.

`src/app/services/auth.ts` lazily loads the Firebase SDK, observes its restored session, signs users in/out, registers accounts, sends verification/reset emails, validates reset codes and updates profiles. Passwords go directly to Firebase through its SDK and are cleared from forms after requests. The app never puts passwords in browser storage. Firebase manages its own authentication persistence. The account guard waits for session restoration before redirecting; it is a navigation aid, not backend authorization. The Express saved-products API separately verifies ID tokens and scopes each operation to the verified UID. History and compact image previews sync through authenticated `/api/history` routes; guest saves are not automatically attached to an account.

### Local development and email links

1. Run `npm start` and use **http://localhost:4200**. Firebase must list `localhost` under Authentication → Settings → Authorized domains. The auth deployment config includes `http://localhost` without a port, as required by Firebase’s provider provisioning. If you prefer `127.0.0.1`, add that hostname separately in the console. Add your eventual public hostname there before launch.
2. Sign in with Google (allow its popup) or register with your email. Real registration creates an account and sends a verification email. Verification failures do not pretend the registration failed: the account page offers a resend action.
3. Firebase’s default email action handler works without extra setup. To use this app’s own verification and new-password screens after publication, set the action URL in Authentication → Templates to `https://YOUR_PUBLIC_HOST/auth/action`. That route handles `mode=verifyEmail` and `mode=resetPassword` with Firebase’s one-use `oobCode`. Never open `/reset-password` without a valid reset-email code; it intentionally shows an invalid-link state.
4. Reset requests always show the same account-neutral confirmation. Invalid, expired and already-used links fail safely. Error messages do not display raw Firebase responses or submitted passwords.

Tests use Firebase SDK mocks and injected test doubles, not real customer accounts or email delivery. Live Google popup completion requires the account owner to select and authenticate with their Google account. The existing npm audit findings are separate from the authentication setup.

## Express + MongoDB backend

Backend code is in `server/src`; setup, endpoint contracts and test details are in [server/README.md](server/README.md). Copy `.env.example` to the ignored `.env` file and add your MongoDB Atlas URI locally. Run `npm run api:dev` and `npm start` in separate terminals. Angular proxies `/api` to port 3000. The API can start without MongoDB, but returns a clear unavailable state instead of pretending account saves succeeded.

`npm run api:build` compiles the backend. `npm run api:test` tests its HTTP behavior; live MongoDB checks skip until a separate `MONGODB_TEST_URI` is supplied. Atlas is not provisioned automatically and no database credentials are included in source.

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.5.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

### Account browsing history and image previews

Signed-in history uses `/api/history` (GET/DELETE) and `/api/history/:id` (PUT/DELETE). Firebase Admin verifies each request; MongoDB `account_history` documents are keyed only by the verified UID. Each account retains its latest 30 entries. History is empty when signed out and resets on account changes. Guests can still search without recording account history.

The browser creates JPEG previews up to 480 pixels on the longest side (maximum 280,000 data-URL characters). Only validated product metadata and this bounded preview are stored, never cached retailer prices or original uploads. Metadata and previews are returned together through authenticated, no-store responses. Deleting or clearing history removes its database previews.

Legacy browser history and IndexedDB images are neither loaded nor automatically imported into any account. Clear site data to remove these old device-only records. Account history is unaffected by clearing browser data. Native browser/cross-device verification remains a manual check.
