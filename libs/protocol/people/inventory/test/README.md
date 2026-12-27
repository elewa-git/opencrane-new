# Member review examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Member access reviews](../README.md) › Member review examples

**Reviewing a member's access**

Prepare a review example → **Test what is revealed** → Correct any exposed detail

Sometimes a review cannot confirm that a member has access, and the reply must avoid giving
away private details. These examples compare a full explanation with a missing grant. They
also fix the page size and the fields a departure review must include. A failure could mean
that private details leak, or that an administrator receives an incomplete departure review.

## What it is responsible for

Distinguish a full explanation from a missing grant. Keep the page size and
required departure fields independent of the implementation.

## Main files

[Member examples](member-inventory.test.ts) cover both accepted and refused replies.

## How it connects

Contributors run these accepted and refused replies through the review checks, with no
account or database needed.

Vitest passes the examples to the [review checks](../src/member-inventory.ts).
No identity service, database or account is needed.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/inventory/test` from the root.
