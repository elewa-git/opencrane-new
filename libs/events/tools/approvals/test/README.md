# Approval examples

Keep saved reasons readable across changes to the approval card.

## What it is responsible for

Read all existing reasons and a record that predates them. Reject an empty
identifier, extra fields and reasons that belong to other events.

## Main files

[approval-decision.test.ts](approval-decision.test.ts) checks the saved choice,
the identity of the member who decided and the optional explanation.
[approval-cancellation.test.ts](approval-cancellation.test.ts) keeps literal
examples separate from the schema.

## How it connects

The tests check the [saved format](../src/approval-cancellation.ts) in memory.
[Protocol tests](../../../../protocol/tools/approvals/test/approvals.test.ts) cover the card.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/tools/approvals/test` from the repository root.
