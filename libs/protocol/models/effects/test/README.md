# Call review examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Model call reviews](../README.md) › Call review examples

**Settling a disputed model charge**

Prepare a sample review → **Check the reply and receipt** → Investigate any mismatch

Reviewers rely on accurate details before and after they save a decision about a charge.
These examples cover four charge states, both kinds of evidence, conflicts and older replies
without receipts. A failure could mean that a saved value changed, an unsafe cent amount was
accepted, or extra receipt details got through.

## What it is responsible for

Keep examples independent of the production choices so a change to a saved
value breaks a test. Reject extra receipt details and unsafe cent amounts.

## Main files

[Review examples](effects.test.ts) exercise the four charge states, both kinds
of evidence, older replies without receipts and the status of a conflict.

## How it connects

Maintainers run the examples directly against the review checks without a database, while
Server tests cover access and saved records.

Vitest supplies example replies directly to the [checks](../src/effects.ts).
The [Server tests](../../../../../apps/server/test/budgets/administration/effects.test.ts) exercise
access and persistence separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/effects/test` at the root.
The examples need no database.
