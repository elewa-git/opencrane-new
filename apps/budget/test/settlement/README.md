# Encrypted settlement tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Budget](../../README.md) › [Writer startup checks](../README.md) › Encrypted settlement tests

**Testing how AI charges are settled**

Queue a saved event → **Report it over an encrypted connection** → Confirm the writer's acknowledgement

Changing a queued report must not change what is charged. These tests alter the amount in a
report, replay a charge and close the listener while a lost Computer is being handled. They
also check that unrelated identities and incomplete replies are refused.

## What it is responsible for

Prove that changing the amount in a queued report cannot alter a charge.
Reject an unrelated identity, a lost lease and an incomplete acknowledgement.

## Main files

[Transport tests](transport.test.ts) replay a charge and close the listener
during a Computer loss. A temporary listener returns invalid replies to check
that the client leaves retries to the queue.

## How it connects

The dispatcher sends each report to the active Budget writer and leaves retries to the queue
when a reply is invalid.

The [private listener](../../src/settlement.ts) uses the ordinary writer's NATS
connection and holds a PostgreSQL lease. The [dispatcher](../../../../libs/budgets/writer/src/settlement-handler.ts)
and writer use [test certificates](../../../../infra/dev-stack/key-check-certificates.ts).
The separate process for spending limits never handles these events.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/settlement/transport.test.ts`.
Use the local NATS fixture and Docker or a disposable PostgreSQL database.
