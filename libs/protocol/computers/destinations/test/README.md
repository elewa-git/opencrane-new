# Website permission tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about computers](../../README.md) › [Website settings](../README.md) › Website permission tests

**Controlling which websites assistants may visit**

Prepare a sample permission reply → **Match it to one website change** → Confirm that mismatches are rejected

Permission to change the website list should apply to one change by one signed-in member.
These tests try replies with extra fields, missing stream positions or details from a
different request. A failure could mean that a permission reply is accepted for the wrong
change or without the information needed to trust it.

## What it is responsible for

Keep a reply tied to one website change by the authenticated member.

## Main files

[Approval tests](approval.test.ts) reject extra fields, missing stream positions
and a reply for a different request.

## How it connects

Developers run these examples after changing the private permission checks, and no
connection is opened.

The tests supply independent wire examples to the [private validators](../src/approval.ts).

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers/destinations/test`.
