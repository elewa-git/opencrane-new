# First owner claim

Follow the first owner through the claim screen.

## What it is responsible for

Check how an installation prints its first claim token and how a person redeems it in a
browser. Confirm that replay keeps the first owner’s access and cannot grant it twice.

## Main files

- [Claim screen](bootstrap-browser.test.ts) exercises setup in the browser.
- [Claim token](bootstrap-token.test.ts) checks the installation command.
- [First owner claim](bootstrap-claim.test.ts) checks token use, concurrent claims and
  access to invitations, the personal assistant and permitted models.

## How it connects

[Server authentication](../../../src/auth/README.md) checks the session. The tests supply
the installation and caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/bootstrap
```
