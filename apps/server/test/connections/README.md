# Connection tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Connection tests

**Connecting a personal account**

Set up an account → **Check owner and consent** → Use it in a call

A member may connect a private account so that an assistant can use a tool with it. These
tests follow that account from setup to later use, checking ownership and consent separately
from the credentials used for a call. A failure could mean that an account is used without
the right consent, or that a call carries the wrong credentials.

## What it is responsible for

Verify ownership and consent separately from the credentials used for a call. Keep all
external replies within the test providers.

## Main files

- [Account examples](account-examples.ts) pin the expected tool policies, consent and replies.
- [Personal credentials](credentials/README.md)
- [OAuth consent and delivery](oauth/README.md)
- [Connection profiles](profiles/README.md)
- [Profile access, blocking and selection](access/README.md)
- [Test login provider](provider/README.md)

## How it connects

A local sign-in provider and credential store supply the replies, so the checks stay within
the test environment.

[Account fixtures](../support/connections/README.md) provide the local OAuth provider and
credential store.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections
```
