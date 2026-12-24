# Computer image checks

Exercise the installed bridge with a temporary Computer identity on the local test cluster.

## What it is responsible for

Issue a signed pass and its public verifier. Keep the private signing key on the
test host and discard it before starting a connection.

## Main files

- [credential.ts](credential.ts) uses the same issuer as the workers.
- [credential.test.ts](credential.test.ts) checks the signed generation against the Pod identity.

## How it connects

[Auth](../../../../libs/auth/main/README.md) issues the pass. The
[private turn check](../private-turns.mjs) sends it to the installed bridge.
The test provider runs inside a temporary namespace.

## How to run or test it

Run this check from the repository root without a running cluster.

```sh
nice -n 10 npx vitest run apps/computer/test/qualification
```
