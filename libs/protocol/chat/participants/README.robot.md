# Chat participants protocol reference

## Package

- Root import `@opencrane/protocol-chat-participants` exposes [src/participants.ts](src/participants.ts).
- Dependencies `zod` and `@opencrane/events-conversations` (`@opencrane/events-conversations/ids`).
- Dependency cycles none.
- Consumers 19 files across runtime importers `web` and `conversations`.

## Exports

| Symbol | Kind | Usage (all / production) | Contract |
| --- | --- | --- | --- |
| `chatColleaguesSchema` | Zod strict object | 4 / 2 | `rows` array of strict `{ memberId: string, displayName: string \| null }`, `next` string or null |
| `chatGroupsSchema` | Zod strict object | 7 / 3 | `rows` array of strict `{ groupId: string, name: string }`, `next` string or null |
| `chatGroupSnapshotSchema` | Zod strict object | 7 / 5 | `groupId` string, `name` string, `position` non-negative integer, `members` reusing `chatColleaguesSchema.shape.rows` |
| `chatParticipantCommandSchema` | Zod union of 3 strict objects | 4 / 3 | Branch 1 `{ id: chatIdSchema, action: 'add', participantId: chatIdSchema, expectedAccessPosition: int >= 0, historyReleaseAcknowledged: true }`, Branch 2 `{ id: chatIdSchema, action: 'add' \| 'remove', participantId: chatIdSchema, expectedAccessPosition: int >= 0 }`, Branch 3 `{ id: chatIdSchema, action: 'leave', expectedAccessPosition: int >= 0 }` |
| `chatParticipantsSchema` | Zod strict object | 4 / 1 | `rows` array of strict `{ memberId: chatIdSchema, displayName: string \| null }`, `joinPosition` positive integer, `accessPosition` positive integer, `canManage` boolean, `canLeave` boolean |

## Boundaries and limitations

- Every schema and nested row schema is strict and rejects unknown properties.
- `chatColleaguesSchema` and `chatGroupSnapshotSchema` validate `memberId` as `z.string()`, whereas `chatParticipantsSchema` and `chatParticipantCommandSchema` validate member and conversation identifiers with `chatIdSchema`.
- `joinPosition` and `accessPosition` on `chatParticipantsSchema` require positive integers (1 or greater), whereas `expectedAccessPosition` on `chatParticipantCommandSchema` and `position` on `chatGroupSnapshotSchema` accept non-negative integers (0 or greater).
- `historyReleaseAcknowledged` is only accepted on `add` commands when set to literal `true`.
- This package verifies schema shapes and field types only. Permission enforcement, `canManage` and `canLeave` evaluation, `expectedAccessPosition` version checks and history-release policy decisions happen elsewhere.
- No Vitest test directory exists for this package.

## Verification

```bash
nice -n 10 npm run typecheck -w libs/protocol/chat/participants
```
