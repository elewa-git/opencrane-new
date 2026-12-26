# Withdrawing a fact from a private turn

Check that correcting or forgetting a fact stops the turn that used it, even if the
Computer reconnects or Server rereads the saved conversation.

## What it is responsible for

Exercise the checks that detect a missing Stop, a stale reply or an unwanted frame
sent after the member changed a fact. Keep other conversations and later turns intact.

## Main files

- [Examples](examples.ts) identify the original turn and the context fields to alter.
- [Stop and reconnect](../../memory-stop-journey.test.ts) changes individual Stop outcomes.
- [Replacement and replay](../../memory-replacement-journey.test.ts) checks the private bytes
  and what a fresh connection can see.

## How it connects

The tests use the same [Memory journey](../../../../../scripts/private-memory-qualification/memory-journey.ts)
as the installation checks. A temporary NATS stream records the changes. The tests replace
the connection and check that no Computer or model request starts.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-stop-journey.test.ts apps/server/test/memory-replacement-journey.test.ts
```
