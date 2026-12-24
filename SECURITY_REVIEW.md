# SnapCompare security review — 13 November 2026

Scope: local source review, npm advisory checks, built-browser credential scan, and existing backend regression tests. This is not a penetration test or a review of deployed Firebase/Atlas/hosting settings. No configuration or credentials were changed.

## Checks completed

- `npm audit --json` and production-only audit: zero reported known vulnerabilities in the installed dependency tree.
- Scanned the built browser assets for the configured SerpApi key, Gemini key and MongoDB connection string: no exact-value matches. Secret values were not printed.
- Firebase Admin verifies bearer tokens. Saved-product ownership comes from verified UID, rather than a UID supplied in the request body.
- Backend tests: 53 passed, one optional integration test skipped. These include authentication, cross-account isolation, malformed requests, retailer destinations and price-history validation.
- Request schemas, body-size limits, image signature checks, rate limits, concurrency limits and request deadlines exist.
- Provider requests use fixed service endpoints. API errors return controlled messages instead of stack traces or provider credentials.
- Account browsing history now uses Firebase-authenticated endpoints and UID-scoped MongoDB documents, including bounded image previews. Saved-product payloads still exclude images. Cross-account access, preview validation and deletion have automated tests; native browser/cross-device verification remains incomplete.

## Findings and launch requirements

### High priority: protect paid API capacity

Recognition, visual search, Shopping and imported history are intentionally public. Their IP-based in-memory rate limits do not enforce a shared daily quota or a global spending cutoff. Direct clients need not send a browser Origin header, so CORS cannot prevent credit exhaustion. Multiple IPs or application instances can bypass a single process's budget assumptions.

Before public launch, add a shared usage store, guest/user allowances, a global daily budget and an enforceable provider-call cutoff. Preserve guest browsing. Configure trusted reverse-proxy handling for the actual deployment rather than trusting arbitrary forwarded IP headers.

### Lower priority: make link validation consistent

The shared `productDestination` validator does not reject every special-use IPv4 range (for example 172.16.0.0/12 and 0.0.0.0/8) or all local hostname suffixes. Server `publicHttps` validation already rejects several of these on image/saved-reference paths, but the shared validator should enforce the same policy everywhere. This finding concerns destination navigation; the reviewed provider calls do not fetch arbitrary client-supplied URLs on the server.

### Production configuration still needs verification

- HTTPS and frontend security headers, especially Content Security Policy, at the deployed frontend host. Helmet on API responses alone does not establish the frontend hosting policy.
- Firebase authorized domains, authentication abuse controls, token revocation policy and production administrative credentials.
- Atlas network access, least-privilege database users, backups and credential rotation procedures. Application readiness is not proof that these settings are restrictive.
- Secret injection on the deployment platform; `.gitignore` rules alone do not prove credentials were never committed or previously published.

### Privacy: account history

New browsing history and compact image previews sync with the verified account. Guest browsing does not record history. Account switching/sign-out clears the visible history and selected product, and stale account responses are ignored. No original uploads or history data are newly persisted in browser storage. Legacy device-only history/images are ignored rather than assigned to an arbitrary account; clear browser site data to remove them. Firebase authentication persistence still follows the configured SDK behavior.

## Recommendation

Address paid-API abuse controls first, then validate production hosting/authentication/database settings and finish real-browser tests. Continue using actual provider observations rather than inserting synthetic history.
