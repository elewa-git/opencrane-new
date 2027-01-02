# Feed projection source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Conversation projections](../../README.md) › [Conversations feed projection](../README.md) › Feed projection source

Start with `conversation-projection.infra.ts` to see how an event reaches a chat. Then read
`conversations.ts` to see what members can read and how older messages are found.

## Main files

- [models](models/README.md) — Describes a saved feed entry and the activity of a chat
- [conversation-projection.infra.ts](conversation-projection.infra.ts) — Applies each event to the chat tables
- [conversation-feed-entry.logic.ts](conversation-feed-entry.logic.ts) — Decides which events and details a chat
  may show
- [conversation-participation.infra.ts](conversation-participation.infra.ts) — Tracks people, activity and
  closing
- [conversation-tables.infra.ts](conversation-tables.infra.ts) — Creates the tables, or stops when old ones need
  a rebuild
- [conversations.ts](conversations.ts) — Reads chat history and lists
- [conversation-rebuild.procedure.ts](conversation-rebuild.procedure.ts) — Replaces the tables from the event log

[Verification](../README.robot.md#verification)
