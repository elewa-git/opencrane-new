# Groups and participants

[Groups and participants](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-groups` | [src/groups.ts](src/groups.ts) |
| `@opencrane/conversations-groups/participants` | [src/participants.ts](src/participants.ts) |
| `@opencrane/conversations-groups/participant-list` | [src/participant-list.procedure.ts](src/participant-list.procedure.ts) |

## Contract

- `GroupSnapshotTooLarge` covers a group that cannot be added in a single permission update.
- `groupListQuery` validates search, continuation and page size before the group lookup.
- A participant request ID cannot be reused for a different chat, person or change.
- The group cache counts every current member, and the participant request index counts saved
  request IDs towards its limit.

- `participantCommand` and `participantList` both use `requireParticipantConversation`, so they
  refuse the same kinds of conversation.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/groups
```
