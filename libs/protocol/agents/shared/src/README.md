# Assistant administration and session replies

Choose which fields the current screen can keep after reading an assistant list.

## What it is responsible for

Validate list rows and receipts, with a smaller set of fields for someone
starting a session.

## Main files

- [Shared assistant checks](shared-assistants.ts) read lists, model choices and saved changes.
- [Assistant types](shared-assistants.types.ts) describe the creation request,
  administrator’s list and member’s choice without grants.

## How it connects

Use the [assistant and resource kinds](../../../../events/agents/main/src/kinds.ts)
and [progress checks](../../../record/receipts/src/progress.ts).
Reuse the [Computer status](../../../computers/inventory/src/status-schema.ts)
and [extra JSON field](../../../json/README.md) checks in the browser.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-agents-shared` at the root.
