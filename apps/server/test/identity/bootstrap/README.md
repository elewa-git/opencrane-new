# First owner claim

Follow the first owner through the claim screen.

## What it is responsible for

Check how an installation prints its first claim token and how a person redeems it in a
browser.

## Main files

- [bootstrap-browser.test.ts](bootstrap-browser.test.ts)
- [bootstrap-token.test.ts](bootstrap-token.test.ts)

## How it connects

[Server authentication](../../../src/auth/README.md) checks the session. The tests supply
the installation and caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/bootstrap
```
