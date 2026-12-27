# Changes made through Memory tools

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Changes made through Memory tools

**Changing a saved fact through an assistant**

Read the current fact → **Save, correct or forget it** → Check access before showing the reply

A member might ask their assistant to correct a fact just as their access changes or the
connection drops. Saving the change and showing the answer need separate checks, because
permission can end between them. A failure here could mean that a change is written twice,
an outdated fact is overwritten or a private reply appears after access has gone.

## What it is responsible for

Check the requester, the loaded revision and each change in permission while a write
waits for a database lock. If the caller loses a reply, it must be able to check the
saved result without writing twice. Stop a reply if the turn or access has ended.

## Main files

- [Personal assistant](personal-memory-delivery.test.ts) checks the read proof,
  command lock and access to the saved fact.
- [Correct](correct-backend-delivery.test.ts) checks the loaded revision and its
  dependencies before replacing a fact.
- [Forget](forget-backend-delivery.test.ts) checks that the old fact is hidden and
  verifies who can recover the receipt while cleanup is pending.
- [Initial delivery](initial/README.md) checks the private facts and rights
  Server verifies before a Computer receives the first input.
- [Polling a live turn](polling/README.md) checks how the Computer stops work
  or clears private output after a fact changes.
- [Access changes](access/README.md) check membership and permission while
  a turn is running or waiting to release a reply.
- [Examples](examples.ts) name the expected replies and the changes that can interrupt
  a command.

## How it connects

The tests run private turns through a local Computer proxy and compare what the caller sees
with the saved events and the rebuilt Memory view.

The [delivery fixtures](../../support/memory/delivery/README.md) run private turns with
a local Computer proxy. The tests compare what the caller sees with the event stream
and the rebuilt Memory view.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery
```
