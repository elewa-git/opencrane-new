# Conversation list read contract

## Candidates

Import both functions and `conversationListScanLimit` from
`@opencrane/projections-conversations-list`. Use the same limit when
deciding whether the page may omit matches.
`conversationListCandidates` reads up to 100 current participation rows, ordered by
latest activity descending, then join position descending. Ordinary late joins
start at zero. A shared child retains the history released to that member.
The [stored preferences](../preferences/src/conversation-list-state.types.ts)
belong to one member's current join. The reader checks creation data with `conversationCreatedDataSchema` and reads
the join time and last participation change through indexes.

## Revision

Supply only authorised candidates to `conversationListRevision`. It reads
the conversation projection generation and fails if the record is absent.
For each supplied candidate the revision uses the conversation ID, activity
and join positions, join event ID, latest participation position and archive
position. Missing preferences count as archive position zero. The reader
checks the archive fields at this step. Read markers and internal reports do
not invalidate the page.

## Access and release

[Server](../../../../apps/server/src/chat/lists/conversation-list.ts) checks
participation before using preferences or searching titles. It repeats the
bounded query and checks the visible revision again before returning the page.
A full scan of 100 rows can leave the list incomplete. Use `ConversationListIncomplete` from `@opencrane/projections-conversations-list/order`
in that case. Import `newestListMatch` from the same [module](src/order.ts) to
sort both authorised chats and the welcome row by descending activity.
Use the second position to break ties. The response must never
give a position or page count derived from denied candidates.
[Main](../../main/README.robot.md#bounded-conversation-candidates) owns replay.

## Verification

The [database tests](test/conversation-list.test.ts) check the exact revision
text, a missing generation, invalid creation data and a damaged archive
position. They change only the disposable database to simulate damage.
The [route tests](../../../../apps/server/test/conversations/direct/lists.test.ts)
also check denied chats, late joins, page limits and signed cursors.
