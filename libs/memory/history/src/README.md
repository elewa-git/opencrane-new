# Fact pages and source links

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Memory history](../README.md) › Fact pages and source links

**Finding a remembered fact**

Receive an approved scope → **Read facts and check sources** → Return a page or one fact

Opening a saved fact raises two questions, namely what it says and which of its sources this
person may follow. This source folder reads the text after access to the scope has been
checked. It then checks membership and the saved message before disclosing a chat link.

## What it is responsible for

Return one consistent page or one fact. Check whether the caller may follow
each source without exposing private message references.

## Main files

- [reads.ts](reads.ts) selects facts and checks the read tables.
- [page-request.schema.ts](page-request.schema.ts) sets the limits and checks a search before it runs.
- [page-cursor.logic.ts](page-cursor.logic.ts) signs page references and refuses altered ones.
- [memory-conflict.logic.ts](memory-conflict.logic.ts) reports that a fact changed after it was read.
- [facts.types.ts](facts.types.ts) describes page bounds, the snapshot, the
  columns returned by each query and the sources that may be disclosed.
- [detail-sources.ts](detail-sources.ts) decides what to show for each source.
- [message-source.ts](message-source.ts) checks membership and the saved message.

## How it connects

[Server](../../../../apps/server/src/memory/routes.ts) supplies a scope and requester.
[Conversations](../../../conversations/README.md) gives the most recent join position.
The [Event Store](../../../event-store/README.md) confirms the selected message.
[Recorded facts](../../recorded-facts/README.md) names erased revisions.
[Memory read contracts](../../../protocol/memory/reads/README.md) define the
reasons a client may receive in place of text or a link.

### Business logic

- Each reply is one consistent page or one fact.
- Sources are checked individually, and private message references stay hidden from callers
  who may not follow them.

<details>
<summary>Technical details</summary>

The [history package](../README.md) reads saved text after a scope check.

</details>

## How to run or test it

Follow the [package instructions](../README.md#how-to-run-or-test-it) to run
the same search and source checks as the Server routes.
