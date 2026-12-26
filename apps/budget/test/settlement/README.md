# Encrypted settlement tests

Check that the dispatcher can report a saved event to the active Budget writer.

## What it is responsible for

Prove that changing the amount in a queued report cannot alter a charge.
Reject an unrelated identity, a lost lease and an incomplete acknowledgement.

## Main files

[Transport tests](transport.test.ts) replay a charge and close the listener
during a Computer loss. A temporary listener returns invalid replies to check
that the client leaves retries to the queue.

## How it connects

The [private listener](../../src/settlement.ts) uses the ordinary writer's NATS
connection and holds a PostgreSQL lease. The [dispatcher](../../../../libs/budgets/writer/src/settlement-handler.ts)
and writer use [test certificates](../../../../infra/dev-stack/key-check-certificates.ts).
The separate process for spending limits never handles these events.

## How to run or test it

Run `nice -n 10 npx vitest run apps/budget/test/settlement/transport.test.ts`.
Use the local NATS fixture and Docker or a disposable PostgreSQL database.
