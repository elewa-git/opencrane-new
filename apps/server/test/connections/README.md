# Connection tests

Follow a private account through setup and later use.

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

[Account fixtures](../support/connections/README.md) provide the local OAuth provider and
credential store.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections
```
