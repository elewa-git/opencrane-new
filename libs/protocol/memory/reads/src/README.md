# Memory reply validators

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Reading Memory](../README.md) › Memory reply validators

**Reading saved memory**

Request saved facts → **Validate the reply** → Display the allowed details

A page of facts, a readable fact and a removal notice each need different details. The
browser has to know which one it received before relying on the contents. These checks
remove text and links that belong to an unavailable record.

## What it is responsible for

Check a reply before the browser relies on its contents. Never keep text
or links from an unavailable record.

## Main files

[Named values](read-values.ts) define scope kinds, fact kinds, statuses
and reasons. [Checks](reads.ts) validate the values. [Types](reads.types.ts)
derive the fields a caller can use after validation.

## How it connects

The Web reader passes the right check to its request helper and handles any refused reads.

[The Web reader](../../../../../apps/web/state/memory/requests/memory-panel-reads.ts)
passes a validator to its request helper and handles refused reads.

### Business logic

```mermaid
flowchart TD
  decision{"Is the record available?"} -->|Yes| yesPath["Keep its checked details"]
  decision -->|No| noPath["Drop its text and links"]
```

- Each kind of reply must contain its own required fields.
- Text and links from an unavailable record are never kept.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
