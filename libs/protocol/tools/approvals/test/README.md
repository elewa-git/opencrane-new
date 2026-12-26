# Approval message examples

Show when a browser can offer a decision and recognise a saved reply.

## What it is responsible for

Keep old cards readable and reject malformed evidence, incomplete pages
and extra fields in the decision.

## Main files

The [approval suite](approvals.test.ts) covers dates, permit uses,
cancellation, the request digest and the save confirmation.

## How it connects

The tests exercise the [message checks](../src/approvals.ts) without a
running gateway or event store. [Server](../../../../../apps/server/test/tools/approvals/decisions/approvals.test.ts)
checks access and replay separately.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/approvals/test` at the root.
