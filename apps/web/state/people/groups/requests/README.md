# Group requests and receipts

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [People state and requests](../../README.md) › [Group membership](../README.md) › Group requests and receipts

**Managing group access**

Submit a group change → **Check receipt and access** → Show the confirmed result

A saved group change may take time to reach the permissions it grants. This part reads both
the group and those permissions before the change is treated as complete.

## What it is responsible for

Read groups, submit one command and look up the same command after a lost reply. A receipt
alone cannot confirm current access.

## Main files

[Group requests](groups-api.ts) check the response and both updates. [Command
types](groups.types.ts) match each request with its receipt and possible failures.

## How it connects

The directory uses it to create groups, group pages use it to change members, and assistant
creation uses it to find possible payers.

The [directory](../../people.store.ts) creates groups. The [group
store](../group-detail.store.ts) changes membership. [Assistant
choices](../../shared-assistants/README.md) also use these reads to find possible payers.

### Business logic

```mermaid
flowchart TD
  decision{"Group and access updated?"} -->|Yes| yesPath["Confirm the change"]
  decision -->|No| noPath["Keep checking"]
```

- After a lost reply, the same request is looked up again.
- Refusal of one change is separate from losing all read access.

## How to run or test it

Run the [People tests](../../README.md#how-to-run-or-test-it). [Request
tests](groups-api.spec.ts) distinguish refusal of a change from losing all read access.
