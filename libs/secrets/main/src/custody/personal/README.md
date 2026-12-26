# Personal conversation keys

Prepare the private key for a member's personal conversations when they join.

## What it is responsible for

Use the original key after a restart. A late join event for a member who has
left must never restore their access or create an assistant.

## Main files

- [personal-keys.ts](personal-keys.ts) checks the member and prepares the key.

## How it connects

The [Ops worker](../../../../../../apps/ops/src/worker.ts) registers the handler
when a personal key directory is configured. [People](../../../../../people/README.md)
checks membership against saved events. [Projections](../../../../../projections/README.md)
supplies the key store. The event history contains no key bytes.

## How to run or test it

Run with the test NATS server and a disposable PostgreSQL database in `PG_TEST_URL`.

```sh
nice -n 10 npx vitest run apps/ops/test/onboarding/personal-keys.test.ts
```
