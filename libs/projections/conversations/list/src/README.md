# Candidate and revision queries

The member list needs a stable order and a way to recognise an outdated cursor.

## What it is responsible for

Load current joins and compute a revision from the rows Server has authorised.

## Main files

[Conversation list](conversation-list.ts) reads possible matches in activity
order. Its second query uses the conversation generation to detect a rebuild.

[Page order](order.ts) compares visible positions after Server checks access
and tells Server when a full scan might have missed another result.

[Sort keys](order.types.ts) give the welcome row the same two positions as each visible chat.

## How it connects

[Main](../../../main/src/conversations.ts) updates the tables.
[Server](../../../../../apps/server/src/chat/lists/README.md) checks each
member's participation before including a row in the revision.

## How to run or test it

Run the [page and access checks](../README.md#how-to-run-or-test-it).
