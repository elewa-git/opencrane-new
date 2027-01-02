# Conversation participation and access

[Conversation participation and access](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-participation/access` | [src/access.ts](src/access.ts) |
| `@opencrane/conversations-participation/models/access-request` | [src/models/access-request.model.ts](src/models/access-request.model.ts) |
| `@opencrane/conversations-participation/children` | [src/child-access.ts](src/child-access.ts) |
| `@opencrane/conversations-participation/member-session` | [src/member-session.ts](src/member-session.ts) |
| `@opencrane/conversations-participation` | [src/participation.ts](src/participation.ts) |
| `@opencrane/conversations-participation/refusals` | [src/participation-refusals.logic.ts](src/participation-refusals.logic.ts) |
| `@opencrane/conversations-participation/changes` | [src/participation-changes.infra.ts](src/participation-changes.infra.ts) |
| `@opencrane/conversations-participation/legacy` | [src/legacy-participation.infra.ts](src/legacy-participation.infra.ts) |
| `@opencrane/conversations-participation/membership` | [src/chat-membership.infra.ts](src/chat-membership.infra.ts) |
| `@opencrane/conversations-participation/chat-refusals` | [src/chat-refusals.logic.ts](src/chat-refusals.logic.ts) |
| `@opencrane/conversations-participation/active-member` | [src/active-chat-member.procedure-step.ts](src/active-chat-member.procedure-step.ts) |
| `@opencrane/conversations-participation/subscription` | [src/subscription-access.procedure-step.ts](src/subscription-access.procedure-step.ts) |

## Contract

- Pass only an `Error` to `isChatRefused`. Treat failures outside the known refusal classes
  as service failures unless the caller recognises a more specific error.
- Bounds each access lookup by the same deadline, fixes socket creation facts so later messages
  cannot change owner or assistant, and rechecks subscriptions via `chatSubscriptionAccess`
  when granting streams change.
- Opens `writeChatAccess` after command history loads to keep write checks short, detects a
  changed position without rereading the conversation, and checks private assistant access
  alongside member participation.
- Reuses one incremental reader per store in `participation`, keeps each conversation's changes
  in a separate map so callers can modify copies safely, and checks legacy records,
  conversation identity and silo when reconstructing older participation.
- Provides `requireInheritedChildAccess` for inherited child parent-join validation and
  `requireMemberSession` or `memberCandidate` for verified session lookups before conversation
  checks.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/participation
```
