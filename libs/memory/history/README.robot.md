# Reading saved facts

## Caller responsibilities

Import `listFacts`, `detailFact` and `memorySnapshot` from `@opencrane/memory-history`.
Import the query schemas and `limits` from `@opencrane/memory-history/page-request`,
`MemoryConflict` from `@opencrane/memory-history/conflict`, and `pageCursor` and
`readCursor` from `@opencrane/memory-history/page-cursor`. Use [Memory access](../main/README.robot.md)
to authorise the requester and resolve the scope first. The caller supplies
the silo, requester, event store and PostgreSQL connection. A cursor proves
which page to resume, never permission to read it.

## Position and generation

`memorySnapshot` compares the last position in the scope stream with the
Memory projection checkpoint. Its default deadline is ten seconds. A missing
or late checkpoint makes the read unavailable. Content queries check the
projection generation and sequence. The reader checks again after the query
to avoid returning facts across a rebuild.

## Search and paging

[page-request.schema.ts](src/page-request.schema.ts) normalises the query to NFC and uses
`memorySearchTerms` from [Projections](../../projections/main/README.md).
The query limit is 256 UTF-8 bytes and eight terms after splitting hyphens.
A search orders by exact match, pinned status, text rank and memory ID.
Keep the cursor's `exact-pin-rank-id-v4` ordering name with that query.
Import [`MemoryPageSettings`](src/facts.types.ts) from
`@opencrane/memory-history/types` to restrict the number of
whole facts and bytes sent for the same snapshot.
An empty query orders by pinned status and memory ID.

The default page limits are 20 facts and 16,384 bytes including the cursor.
The reader selects one extra ID to detect another page. A fact too large for
a page on its own returns its ID, revision and `page_limit`. A caller may
reserve space for the rest of its response by passing smaller bounds.

The cursor contains the search identity, offset and first page time. The
identity covers the silo, requester, scope, normalised query, ordering version,
saved position and projection generation.
[Server](../../../apps/server/README.robot.md#memory-scope-and-search-reads)
rejects a cursor over 2,000 characters with HTTP 422. A failed signature,
invalid contents or a different search identity raises `MemoryConflict`
and Server returns HTTP 409.

## Source links

[detail-sources.ts](src/detail-sources.ts) checks each source separately.
It replaces a statement with a label. For a chat message, import `messageAccess`
from `@opencrane/memory-history/message-source`. It requires access through
[Conversations](../../conversations/README.md), a current feed checkpoint and
a message at or after the requester’s join position. It checks the event at
that position against the silo and message ID. A [human message](../../events/conversations/main/src/chat-event-type.ts)
uses its event id. An [assistant report](../../events/conversations/reports/README.md)
uses the message id in its data. Neither a refusal nor an
unavailable source includes the hidden reference.
Use `MemoryReadStatus` and `MemoryReadReason` from
`@opencrane/protocol-memory-reads/values` for replies. Translate an erased
revision to `forgotten`. Keep `quarantined` separate from a destroyed key.

## Verification

Run `nice -n 10 npm test -- libs/memory/history/test` for the
[page reference checks](test/README.md). These run without a database.

Use the [Server test setup](../../../apps/server/README.md#how-to-run-or-test-it)
with PostgreSQL, NATS and OpenFGA available.
[Memory tests](../../../apps/server/test/memory/README.md) cover permissions,
paging, exact matches, expiry and source links. [Tool tests](../../../apps/server/test/memory/mcp/README.md)
exercise the same reader with a smaller response allowance.
