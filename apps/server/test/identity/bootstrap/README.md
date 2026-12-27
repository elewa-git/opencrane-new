# First owner claim

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Sign-in and session checks](../README.md) › First owner claim

**Setting up a new installation**

Print the claim token → **Claim the first owner role** → Invite other members

A new installation needs a first owner who can invite others and use the personal assistant.
These tests follow the claim from the printed token to the browser screen, including two
people claiming at once. A failure could mean the first owner loses access when saved events
are replayed, or access is granted twice.

## What it is responsible for

Check how an installation prints its first claim token and how a person redeems it in a
browser. Confirm that replay keeps the first owner’s access and cannot grant it twice.

## Main files

- [Claim screen](bootstrap-browser.test.ts) exercises setup in the browser.
- [Claim token](bootstrap-token.test.ts) checks the installation command.
- [First owner claim](bootstrap-claim.test.ts) checks token use, concurrent claims and
  access to invitations, the personal assistant and permitted models.

## How it connects

The tests run the installation command and claim screen, then use Server's authentication to
check the owner's access.

[Server authentication](../../../src/auth/README.md) checks the session. The tests supply
the installation and caller.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/bootstrap
```
