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
Use `closeCleanupPrincipal` from the same module to recognise when Server
recorded a turn ending during chat closure.
Use `ChatStream` from `@opencrane/events-conversations/identity` to distinguish
messages from changes in participation when appending or replaying events.
Import `conversationEventId` from `@opencrane/events-conversations/identity`
to check the recorded ID against a current or earlier conversation subject.
[Identity cases](test/identity.test.ts) pin both formats and the preference author.
[Membership](../membership/README.robot.md) checks group and child audiences.

## Preferences

Use `conversationPreferenceStream` from `@opencrane/events-conversations/identity`
for the registered `chat-state` stream. Use `conversationPreferenceSubject(memberId)`
for a specific member and `validPreferenceIdentity` to check a saved command.
[The subject checks](src/conversation.ts) require a command ID, a human writer
matching `data.memberId` and the subject `chat-state-<memberId>`.
[Membership](../membership/README.robot.md#preferences) checks the join,
archive setting and read position.
