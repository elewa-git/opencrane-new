# Reading and sending approval decisions

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Tool requests and drafts](../../README.md) › [Decisions about a tool request](../README.md) › Reading and sending approval decisions

**Approving an assistant's action**

Choose on the card → **Send the decision once** → Check the receipt

An approval covers one action in one conversation. This part sends the person's decision and
checks the server's receipt before treating it as saved. The requester can also save a
personal rule when the card offers one.

## What it is responsible for

Cancel old reads when the person leaves. Check the server receipt before
counting a decision as saved. Keep a personal rule tied to the version the
person reviewed.

## Main files

[Approval requests](approval-requests.ts) read the current cards and send
a decision once. [Read cancellation](approval-read-signal.ts) limits the wait
and stops periodic updates. [Tool choices](approval-tool-choice.ts) check
whether this card allows a lasting choice before sending it.

## How it connects

The card store supplies the conversation and session, then decides how to recover if a reply
is lost.

The [card store](../approval-cards.store.ts) supplies the conversation and
session token. [Server](../../../../../server/src/chat/README.md) checks
permission. The store decides how to recover if the reply is lost.

### Business logic

```mermaid
flowchart TD
  decision{"Was a receipt checked?"} -->|Yes| yesPath["Count it as saved"]
  decision -->|No| noPath["Lock until resolved"]
```

- A lost reply keeps the request locked until its status is resolved.
- A personal rule stays tied to the version reviewed.

## How to run or test it

Run the [approval checks](../README.md#how-to-run-or-test-it).
A lost reply must leave the request locked until a status check resolves it.
