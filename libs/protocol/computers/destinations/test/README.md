# Website permission tests

Check the private approval messages without opening a connection.

## What it is responsible for

Keep a reply tied to one website change by the authenticated member.

## Main files

[Approval tests](approval.test.ts) reject extra fields, missing stream positions
and a reply for a different request.

## How it connects

The tests supply independent wire examples to the [private validators](../src/approval.ts).

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers/destinations/test`.
