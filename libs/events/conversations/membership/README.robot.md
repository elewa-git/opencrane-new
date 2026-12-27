# Conversation membership contracts

## Starting audience

Import named checks directly from `@opencrane/events-conversations-membership`.
Use `conversationCreatedDataSchema` before calling `conversationParticipantIds`.
An assistant session starts with its creator. An earlier record can omit the mode.
A direct chat requires two distinct participants, including the creator.
Groups supply their participant list. Shared children supply initial joins.

## Group and child checks

`@opencrane/events-conversations-membership/groups` provides [participant checks](src/groups.ts).
`hasDirectParticipants` requires two different participants including the creator.
The caller must first check that the list has exactly two entries.
`groupConversationSchema` accepts 2 to 100 distinct participants including the
creator. Supply `groupId` and `groupSnapshotPosition` together or leave both out.
`groupConversationCommandSchema` limits new groups to 97 participants.
The [chat request](../../../conversations/commands/src/request.ts)
uses `minimumGroupSize` and `maximumInitialParticipants` for these bounds.

`@opencrane/events-conversations-membership/children` checks [child records](src/children.ts).
A child has 1 to 97 distinct initial joins. Each join precedes the parent message,
which precedes the request. The creator must appear in the initial joins. The
parent and child must be different conversations. New joins and removals carry
the position of the review.

## Later changes

Use `participantAddedDataSchema` and `participantRemovedDataSchema` to read ordinary
participant changes and child records with reviewed joins. Use
`conversationClosedDataSchema` for the conversation and the member closing it.
The surrounding event and the caller’s current access are checked separately.

## Preferences

Import the two [saved record checks](src/preferences.ts) from
`@opencrane/events-conversations-membership/preferences`. Both require
`conversationId`, `memberId` and a non-empty `joinEventId`.
`conversationArchiveSetDataSchema` requires a boolean `archived`.
`conversationReadAdvancedDataSchema` requires a positive integer `throughPosition`
and a non-empty `throughEventId`. Both reject extra fields. The
[subject check](../main/README.robot.md#preferences) verifies the author.

## Verification

The [preference tests](test/preferences.test.ts) require a join ID for both archive
and read records. The [group](../../../../tests/events/people/test/group-mode.test.ts) and
[child](../../../../tests/events/children/test/shared-child.test.ts) examples
exercise the registered formats. The [registry tests](../../../../tests/events/registry/README.md)
also check strictness and payload examples.
