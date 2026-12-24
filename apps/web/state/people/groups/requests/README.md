# Group requests and receipts

Check that a saved change appears in the group and in the permissions it grants.

## What it is responsible for

Read groups, submit one command and look up the same command after a lost reply. A receipt
alone cannot confirm current access.

## Main files

[Group requests](groups-api.ts) check the response and both updates. [Command
types](groups.types.ts) match each request with its receipt and possible failures.

## How it connects

The [directory](../../people.store.ts) creates groups. The [group
store](../group-detail.store.ts) changes membership. [Assistant
choices](../../shared-assistants/README.md) also use these reads to find possible payers.

## How to run or test it

Run the [People tests](../../README.md#how-to-run-or-test-it). [Request
tests](groups-api.spec.ts) distinguish refusal of a change from losing all read access.
