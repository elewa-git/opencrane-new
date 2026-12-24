# Conversation field contracts

## Modes

Import `ConversationMode` from `@opencrane/events-conversations/modes`.
The [saved choices](src/modes.ts) cover direct chats, groups and assistant sessions.
Import `AssistantKind` from [assistant records](../../agents/README.robot.md#assistant-kinds).

## Identifiers

`@opencrane/events-conversations/ids` owns `chatIdSchema` and `conversationId`.
The [identifier checks](src/ids.ts) accept non-empty strings up to 200 characters
without whitespace, dots, asterisks or greater-than signs. A user conversation
also rejects the reserved `provider-` prefix.

## Membership

`@opencrane/events-conversations/groups` provides [participant checks](src/groups.ts).
`hasDirectParticipants` requires two different participants including the creator.
The caller must first check that the list has exactly two entries.
`groupConversationSchema` accepts 2 to 100 distinct participants including the
creator. Supply `groupId` and `groupSnapshotPosition` together or leave both out.
`groupConversationCommandSchema` limits new groups to 97 participants.
The [chat request](../../../conversations/main/src/turns/messages/commands.ts)
uses `minimumGroupSize` and `maximumInitialParticipants` for these bounds.

`@opencrane/events-conversations/children` checks [child records](src/children.ts).
A child has 1 to 97 distinct initial joins. Each join precedes the parent message,
which precedes the request. The creator must appear in the initial joins. The
parent and child must be different conversations. New joins and removals carry
the position of the review.

## Preferences

`@opencrane/events-conversations/preferences` checks [saved preferences](src/preferences.ts).
Archive settings carry a boolean. A read position needs a positive position and
the ID of the event at that position. Both record the conversation, member and
join event. [The subject checks](../../main/src/conversation.ts) compare the
surrounding record with the member who issued the command.
