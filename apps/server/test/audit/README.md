# Audit history

Verify the history an administrator can see when an assistant tries to use a
model or tool and the final cost may still be in doubt.

## What it is responsible for

Check that Server returns only the records the reader may see. Keep private
evidence out of the reply, including when permission changes during a read.

## Main files

- [Browser history](audit-browser.test.ts) checks what an administrator can see on screen.

- [Saved values](choices.ts) keep test roles and outcomes independent of the service constants.
- [Event examples](example.ts) fill in the saved fields shared by both suites.
- [Dispatch](audit-dispatch.test.ts) follows requests and attempts to contact a provider.
- [Resolution](audit-resolution.test.ts) covers settlement, releases and late evidence.

## How it connects

The [Server fixtures](../README.md) use disposable NATS, PostgreSQL and
OpenFGA instances. The [history contract](../../../../libs/protocol/record/history/README.md)
describes the reply that Web can display.

## How to run or test it

From the repository root, run the tests with Docker available.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/audit
```
