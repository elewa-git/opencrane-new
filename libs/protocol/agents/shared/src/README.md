# Assistant administration and session replies

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Shared assistant messages](../README.md) › Assistant administration and session replies

**Sharing an assistant with a team**

Receive the assistant list → **Keep the fields this screen needs** → Show the list or session choices

An administrator managing assistants needs more detail than a member starting a
conversation. This code checks each list and receipt, then keeps the fields that suit the
screen. For example, a member's choices leave out the grants given to the assistant.

## What it is responsible for

Validate list rows and receipts, with a smaller set of fields for someone
starting a session.

## Main files

- [Shared assistant checks](shared-assistants.ts) read lists, model choices and saved changes.
- [Assistant types](shared-assistants.types.ts) describe the creation request,
  administrator’s list and member’s choice without grants.

## How it connects

The administration screen and the session picker each call the check that matches what they
need to show.

Use the [assistant and resource kinds](../../../../events/agents/main/src/kinds.ts)
and [progress checks](../../../record/receipts/src/progress.ts).
Reuse the [Computer status](../../../computers/inventory/src/status-schema.ts)
and [extra JSON field](../../../json/README.md) checks in the browser.

### Business logic

```mermaid
flowchart TD
  decision{"Is this the administrator's list?"} -->|Yes| yesPath["Keep grants"]
  decision -->|No| noPath["Leave grants out"]
```

- Administrators can read grants and follow saved changes.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-agents-shared` at the root.
