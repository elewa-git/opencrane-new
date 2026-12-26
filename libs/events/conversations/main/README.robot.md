# Conversation field contracts

## Modes

Import `ConversationMode` from `@opencrane/events-conversations/modes`.
The [saved choices](src/modes.ts) cover direct chats, groups and assistant sessions.
Import `AssistantKind` from [assistant records](../../agents/main/README.robot.md#assistant-kinds).

## Identifiers

`@opencrane/events-conversations/ids` owns `chatIdSchema` and `conversationId`.
The [identifier checks](src/ids.ts) accept non-empty strings up to 200 characters
without whitespace, dots, asterisks or greater-than signs. A user conversation
also rejects the reserved `provider-` prefix.

## Subjects and event names

Import `ConversationEventType` from `@opencrane/events-conversations/names`.
The [event names](src/chat-event-type.ts) identify creation, changes to
participation, posted messages, stop requests and closure. They also distinguish
a member's archive choice from an advance in that member's read position.
Import `conversationEventId` from `@opencrane/events-conversations/identity`
to check the recorded ID against a current or earlier conversation subject.
[Membership](../membership/README.robot.md) checks group and child audiences.

## Preferences

`@opencrane/events-conversations/preferences` checks [saved preferences](src/preferences.ts).
Archive settings carry a boolean. A read position needs a positive position and
the ID of the event at that position. Both record the conversation, member and
join event. [The subject checks](src/conversation.ts) compare the
surrounding record with the member who issued the command.
