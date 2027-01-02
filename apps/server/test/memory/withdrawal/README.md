# Withdrawing a fact from a private turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Withdrawing a fact from a private turn

**Correcting what an assistant remembers**

Member changes a fact → **Stop the affected turn** → Member starts a later turn

A member may correct or forget a fact while an assistant is still using it to write a reply.
These tests check that the affected turn stops, even if the Computer reconnects or Server
rereads the saved conversation. A failure could mean that a stale reply reaches the member
after they withdrew the fact, or that an unrelated conversation is interrupted.

## What it is responsible for

Exercise the checks that detect a missing Stop, a stale reply or an unwanted frame
sent after the member changed a fact. Keep other conversations and later turns intact.

## Main files

- [Examples](examples.ts) identify the original turn and the context fields to alter.
- [Stop and reconnect](memory-stop-journey.test.ts) changes individual Stop outcomes.
- [Replacement and replay](memory-replacement-journey.test.ts) checks the private bytes
  and what a fresh connection can see.

## How it connects

The tests follow the same Memory journey as the installation checks, using a temporary event
stream to confirm that a replaced connection starts no Computer or model request.

The tests use the same [Memory journey](../../../../../scripts/private-memory-qualification/memory-journey.ts)
as the installation checks. A temporary NATS stream records the changes. The tests replace
the connection and check that no Computer or model request starts.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/withdrawal
```
