# Private profile receipts

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Connection fixtures](../README.md) › Private profile receipts

**Connecting a private account**

Save a private profile → **Lose the reply** → Recover the original receipt

A member may save a private account and lose the connection before seeing confirmation.
These helpers recreate that situation, and can delay history or remove the person's
membership during the request. A failure could mean that the wrong change was reported, a
former member saw a receipt or a credential appeared in a reply or log.

## What it is responsible for

Start a temporary Server, publish a reviewed tool and record the member’s own profile.
Let the test restart the reader, delay history or remove membership while a request
is in progress. The test chooses the operation and checks its exact result.

## Main files

- [Receipt server](receipt-server.ts) creates sessions and a local profile. It checks
  the membership and ownership streams that Server reads before disclosing a change.
- [Receipt examples](receipt-examples.ts) name the history faults, expected events and
  time limits shared by the two suites.

## How it connects

Profile tests call the real Server routes, compare each receipt with its original event and
reject extra details in any refusal.

The [profile tests](../../../connections/profiles/README.md) call the real routes
against temporary NATS, OpenFGA and PostgreSQL services. They use the
[account reply checks](../../../connections/access/profile-responses.ts) to compare
each receipt with the original event and reject extra fields in a refusal.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/profiles
```
