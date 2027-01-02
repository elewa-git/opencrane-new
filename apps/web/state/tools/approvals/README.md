# Decisions about a tool request

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Decisions about a tool request

**Approving an assistant's action**

Assistant requests a tool → **Review and decide** → Check the saved decision

An assistant may need a person's decision before using a tool. This part keeps that pending
choice apart from the latest saved approval, because a missing reply cannot show whether the
action was allowed.

## What it is responsible for

Keep unresolved decisions locked while the browser checks the latest cards.
Ignore replies for an earlier visit to a conversation. Offer a lasting
personal tool choice only when the reviewed request permits it.

## Main files

[The card store](approval-cards.store.ts) follows the current conversation
and checks whether a person can act. The [allowed choices](approval-cards.types.ts)
match the personal permissions the browser can save from a request. Leaving the conversation stops any
pending permission save from also approving the original action.
[Approval state](approval-state.ts) compares the last choice with the current card.
[Requests](requests/README.md) send the session token and check the receipt.
[The drawer](approval-drawer.store.ts) remembers which card a person opened.
[Read cancellation](requests/approval-read-signal.ts) limits how long a check can take.
[A personal choice](requests/approval-tool-choice.ts) saves a permission against the version
the person reviewed.

## How it connects

The cards in chat use it to show requests, and a saved personal choice also appears under My
tools.

The [cards in chat](../../../src/app/features/tools/approvals/README.md) display
[Protocol approval records](../../../../../libs/protocol/tools/approvals/src/approvals.ts).
A personal choice goes through [Server](../../../../server/src/integrations/README.md)
and is also visible under My tools. Server still checks each decision.

### Business logic

```mermaid
flowchart TD
  decision{"Is a lasting choice permitted?"} -->|Yes| yesPath["Offer a personal rule"]
  decision -->|No| noPath["Decide this action only"]
```

- Unresolved decisions stay locked while the latest cards are checked.
- A lasting choice appears only when the request permits it.
- The server still checks every decision.

## How to run or test it

Run the card and personal choice tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/approvals/*.spec.ts'
```
