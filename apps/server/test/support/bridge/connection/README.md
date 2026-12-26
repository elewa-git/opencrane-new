# Test credentials for the Computer bridge

Give Server tests their own signing key when a Computer might need to resume
a conversation.

## What it is responsible for

Issue credentials locally. A test can provide a directory and remove it during
cleanup, or request an issuer that removes its key as soon as it has loaded it.
The calling fixture owns the socket and report journal.

## Main files

[The local issuer](issuer.ts) writes a private key that only the test user can
read, then loads it with the same token issuer that Server uses.

## How it connects

[Server](../../../../src/chat/README.md) uses [Auth](../../../../../../libs/auth/README.md)
to sign credentials. The [budget stop tests](../../../budgets/stops/README.md)
use these credentials to check reconnects and interruptions on the Computer.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/stops/bridge-budget-stop.test.ts
```
