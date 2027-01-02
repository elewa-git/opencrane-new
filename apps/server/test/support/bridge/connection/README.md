# Test credentials for the Computer bridge

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Computer bridge replay](../README.md) › Test credentials for the Computer bridge

**Testing a Computer connection**

Create a temporary signing key → **Issue a test credential** → Reconnect to the Computer

Server and a Computer need a valid signed credential when they reconnect to continue a
conversation. This helper gives a test its own private signing key and issues credentials
locally. A failure here could stop a test connection from resuming, or leave a temporary key
behind after it should have been removed.

## What it is responsible for

Issue credentials locally. A test can provide a directory and remove it during
cleanup, or request an issuer that removes its key as soon as it has loaded it.
The calling fixture owns the socket and report journal.

## Main files

[The local issuer](issuer.ts) writes a private key that only the test user can
read, then loads it with the same token issuer that Server uses.

## How it connects

Budget stop tests use these credentials to check reconnections and interruptions, while the
calling fixture looks after the connection and its report journal.

[Server](../../../../src/chat/README.md) uses [Auth](../../../../../../libs/auth/README.md)
to sign credentials. The [budget stop tests](../../../budgets/stops/README.md)
use these credentials to check reconnects and interruptions on the Computer.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/stops/bridge-budget-stop.test.ts
```
