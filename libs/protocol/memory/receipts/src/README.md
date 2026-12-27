# Memory receipt validators

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Memory change receipts](../README.md) › Memory receipt validators

**Changing saved memory**

Send one memory command → **Check its result** → Update the panel

The Memory panel needs proof before it tells someone that a change worked. Saving,
correcting and forgetting each need different proof. These checks also recognise a fact that
is already hidden while its cleanup continues.

## What it is responsible for

Separate the evidence required to confirm a save, correction or removal.
A hidden fact may still be waiting for cleanup.

## Main files

[Validators](receipts.ts) check each response. [Types](receipts.types.ts)
derive the fields available after the check. [Result values](receipt-values.ts)
keep the checks and Web in agreement about every accepted reply. They also
tell a reader that saving a nightly setting does not start work.

## How it connects

The Web stores match each checked reply to the member's request, while Server decides who
may change a fact.

The [Web stores](../../../../../apps/web/state/memory/README.md) match
the checked reply to the member's request. Server decides who may change a fact.

### Business logic

```mermaid
flowchart TD
  decision{"Does the evidence fit the operation?"} -->|Yes| yesPath["Match it to the request"]
  decision -->|No| noPath["Leave the change unconfirmed"]
```

- Each result must contain the evidence required for its own operation.
- Saving a nightly setting confirms the setting and does not start work.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
