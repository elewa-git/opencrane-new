# Decisions about a tool request

The browser keeps a person's pending decision separate from the latest saved
approval. A missing reply cannot tell the person whether the action was allowed.

## What it is responsible for

Keep unresolved decisions locked while the browser checks the latest cards.
Ignore replies for an earlier visit to a conversation. Offer a lasting
personal tool choice only when the reviewed request permits it.

## Main files

[Approval state](approval-state.ts) compares the last choice with the current card.
[Read cancellation](approval-read-signal.ts) limits how long a check can take.
[Personal choices](approval-tool-choice.ts) saves a permission against the version
the person reviewed.

## How it connects

The [cards in chat](../../../src/app/features/tools/approvals/README.md) display
[Protocol approval records](../../../../../libs/protocol/main/src/approvals.ts).
A personal choice goes through [Server](../../../../server/src/integrations/README.md)
and is also visible under My tools. Server still checks each decision.

## How to run or test it

Run the card and personal choice tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/tools/approvals/*.spec.ts'
```
