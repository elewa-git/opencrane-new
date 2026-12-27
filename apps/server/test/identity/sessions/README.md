# Session access and sign-out

Check which organisation a session can access and how the server ends that session.

## What it is responsible for

Find API routes that skip the organisation check. Verify that an unsafe provider address
stays out of both the sign-out reply and the server logs, even when the local session ends.

## Main files

- [Organisation checks](organisation-check.test.ts) follow the session check through
  Server routes, member access and permission requests.
- [Spending route checks](spending-organisation.ts) follow the registered callback into
  the [report handler](../../../src/models/spending/report.ts). They require the
  organisation refusal before the first lookup and reject a local replacement
  for an imported check.
- [Sign-in requests](login-contract.test.ts) check repeated query fields, the public
  redirects for a different organisation or unavailable provider, and
  the return home when Server cannot read welcome progress.
- [Sign-out replies](logout-contract.test.ts) check redirects, session cookies and
  the warning for a refused address.

## How it connects

The tests read the [Server source](../../../src/README.md) and call its
[authentication routes](../../../src/auth/README.md). Sign-in uses a loopback provider
and the [welcome fixture](../../support/onboarding/README.md). The failure check
replaces the welcome lookup after Server verifies membership. Sign-out uses a
test provider address and still verifies a real session cookie.

## How to run or test it

Follow the [Server test setup](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/sessions
```
