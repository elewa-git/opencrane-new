# Computer list examples

Use example replies to check the information an owner may read.

## What it is responsible for

Check a waiting assistant, an assigned computer, the possible statuses and
the details a public list must exclude.

## Main files

[`computers.test.ts`](computers.test.ts) supplies independent examples of
both valid and malformed replies.

## How it connects

Vitest runs [the checks](../src/computers.ts) in memory without a database
or a running computer.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers/inventory/test` at the root.
