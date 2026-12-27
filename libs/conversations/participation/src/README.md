# Participation and access sources

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation participation and access](../README.md) › Participation and access sources

Start with the participation reader to see how joins and removals decide who belongs and what
they may read.

## Main files

- [participation.ts](participation.ts) — Works out who is in a conversation, where their history
  starts and whether it has closed
- [participation-changes.ts](participation-changes.ts) — Follows joins and removals on the
  participation stream
- [legacy-participation.ts](legacy-participation.ts) — Finds joins and removals saved before that
  stream existed
- [participation-refusals.ts](participation-refusals.ts) — Separates a refusal from access that is
  still being applied
- [access.ts](access.ts) — Checks permission to read or post in a conversation
- [active-chat-member.ts](active-chat-member.ts) — Requires an active member before any chat
  access is considered
- [chat-membership.ts](chat-membership.ts) — Reads whether someone is still a member of the silo
- [subscription-access.ts](subscription-access.ts) — Repeats the access check for someone watching
  live updates
- [chat-refusals.ts](chat-refusals.ts) — Tells a refused request apart from a failed service
- [child-access.ts](child-access.ts) — Ties a side conversation to the joins of its parent chat
- [member-session.ts](member-session.ts) — Finds the member behind a signed-in session
- [reader-identity.ts](reader-identity.ts) — Checks the silo and conversation used to look up
  cached facts
- [models](models/README.md) — Describes access requests and participant changes

[Verification](../README.robot.md#verification)
