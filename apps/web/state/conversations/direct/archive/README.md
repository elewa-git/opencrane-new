# Archiving a direct chat

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Archiving a direct chat

**Tidying the conversation list**

Pick a direct chat → **Archive it** → See the updated list

A finished chat can clutter the list while other people still need it. Archiving puts it
away for one member and leaves everyone else's view alone.

## What it is responsible for

Remember the original command after an interrupted request. Offer the
same change again only after the server confirms it is missing.

## Main files

The [archive store](archive.store.ts) keeps the reviewed row, the pending
choice and the message a member sees after checking it.

## How it connects

The direct chat page reloads the selected chat after the choice and shows the member what
happened.

The [page](../page.store.ts) reloads the selected chat. The
[request helpers](../requests/README.md) save and check the choice
against the member’s current join.

### Business logic

```mermaid
flowchart TD
  decision{"Did Server confirm the request is missing?"} -->|Yes| yesPath["Offer the change again"]
  decision -->|No| noPath["Do not repeat the change"]
```

- The choice covers only the member's current time in the conversation.
- After an interrupted request, the same change is offered again only once the server
  confirms the first one is missing.

## How to run or test it

Run the [archive tests](archive.store.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
