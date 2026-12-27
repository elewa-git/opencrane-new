# Computer list examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about computers](../../README.md) › [Computer inventory](../README.md) › Computer list examples

**Managing an organisation's computers**

Prepare example rows → **Check valid and malformed replies** → Protect the public computer list

An owner may open the computer list while a new assistant is still waiting for a computer.
These examples cover that wait, an assigned computer and each possible status. A failure
could mean that a valid row is refused, a malformed reply is accepted or a private detail
reaches the public list.

## What it is responsible for

Check a waiting assistant, an assigned computer, the possible statuses and
the details a public list must exclude.

## Main files

[`computers.test.ts`](computers.test.ts) supplies independent examples of
both valid and malformed replies.

## How it connects

Developers run these examples in memory to check the public reply, without a database or a
running computer.

Vitest runs [the checks](../src/computers.ts) in memory without a database
or a running computer.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers/inventory/test` at the root.
