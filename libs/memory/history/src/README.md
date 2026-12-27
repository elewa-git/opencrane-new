# Fact pages and source links

The [history package](../README.md) reads saved text after a scope check.

## What it is responsible for

Return one consistent page or one fact. Check whether the caller may follow
each source without exposing private message references.

## Main files

- [reads.ts](reads.ts) selects facts, checks the read tables and signs page references.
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

## How to run or test it

Follow the [package instructions](../README.md#how-to-run-or-test-it) to run
the same search and source checks as the Server routes.
