# Candidate and revision queries

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Conversation projections](../../README.md) › [Conversation list reader](../README.md) › Candidate and revision queries

**Finding a conversation**

Load current joins → **Order permitted chats** → Return a page

Moving through a long chat list only works if the order holds steady between pages. This
code loads a member's current joins and arranges the chats the server has allowed. It also
helps the server recognise when an earlier page is out of date.

## What it is responsible for

Load current joins and compute a revision from the rows Server has authorised.

## Main files

[Conversation list](conversation-list.ts) reads possible matches in activity
order. Its second query uses the conversation generation to detect a rebuild.

[Page order](order.ts) compares visible positions after Server checks access
and tells Server when a full scan might have missed another result.

[Sort keys](order.types.ts) give the welcome row the same two positions as each visible chat.

## How it connects

The server checks participation before a chat counts towards the list revision, then uses
the ordered result to build the member's page.

[Main](../../feed/src/conversation-projection.infra.ts) updates the tables.
[Server](../../../../../apps/server/src/chat/lists/README.md) checks each
member's participation before including a row in the revision.

### Business logic

```mermaid
flowchart TD
  decision{"Could the scan have missed a result?"} -->|Yes| yesPath["Warn the server"]
  decision -->|No| noPath["Use the ordered page"]
```

- The welcome entry is sorted by the same kind of positions as every visible chat.
- The server is told when a full scan might have missed another result.
- A rebuild of the conversation tables is detected when the revision is read.

## How to run or test it

Run the [page and access checks](../README.md#how-to-run-or-test-it).
