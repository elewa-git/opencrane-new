# Member review examples

Check which details an administrator may receive when access cannot be confirmed.

## What it is responsible for

Distinguish a full explanation from a missing grant. Keep the page size and
required departure fields independent of the implementation.

## Main files

[Member examples](member-inventory.test.ts) cover both accepted and refused replies.

## How it connects

Vitest passes the examples to the [review checks](../src/member-inventory.ts).
No identity service, database or account is needed.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/inventory/test` from the root.
