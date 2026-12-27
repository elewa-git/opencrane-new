# Chat participants protocol

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Chat Message Contracts](../README.md) › Chat participants protocol

User manages chat members → **Participant command or response checked** → Conversation membership updated or displayed elsewhere

## What this is

People need to find colleagues and groups, see who is in a chat, add or remove members and leave when they no longer need to take part. `@opencrane/protocol-chat-participants` checks the format of the commands and responses used for these tasks.

Sharing these checks helps Web and the conversation service agree on what each message means, including its place in a list or the version of a chat it refers to. Actions are authorised and carried out elsewhere.

Callers in `web` and `conversations` import the checks directly from `@opencrane/protocol-chat-participants` (mapped to `src/participants.ts`). They get back checked participant commands and checked colleague, group and roster responses.

## Where it fits

This package sits on the boundary between `web` and `conversations`, giving both the same format for participant commands and responses.

```mermaid
flowchart LR
  web["web"] -->|sends participant commands| conversations["conversations"]
  conversations -->|returns colleague, group and participant payloads| web
  web -.-> part["@opencrane/protocol-chat-participants"]
  conversations -.-> part
  part -.-> zod["zod"]
  part -.-> eventsConv["@opencrane/events-conversations"]
```

### Business logic

Every schema in this package uses strict object validation so unrecognised fields fail immediately. Participant commands branch by `action` to enforce which fields are permitted for each operation.

- An `add` command requires `id`, `participantId` and a non-negative integer `expectedAccessPosition`, and optionally accepts `historyReleaseAcknowledged` set strictly to `true`.
- A `remove` command requires `id`, `participantId` and a non-negative integer `expectedAccessPosition`.
- A `leave` command requires `id` and a non-negative integer `expectedAccessPosition`, with no `participantId` field.

This contract verifies payload shapes, identifier formats, action names and boolean or integer bounds. Decisions about whether a caller is permitted to manage or leave a conversation, whether `expectedAccessPosition` matches current state and whether an `add` operation requires `historyReleaseAcknowledged` are made elsewhere.

```mermaid
flowchart TD
  cmd["Participant command payload"] --> action{"action value"}
  action -->|add| hasAck{"historyReleaseAcknowledged present"}
  hasAck -->|Yes| ackTrue{"Value equals true"}
  ackTrue -->|Yes| validAddAck["Accept add with id, participantId and expectedAccessPosition"]
  ackTrue -->|No| reject["Reject command"]
  hasAck -->|No| validAdd["Accept add with id, participantId and expectedAccessPosition"]
  action -->|remove| validRemove["Accept remove with id, participantId and expectedAccessPosition"]
  action -->|leave| validLeave["Accept leave with id and expectedAccessPosition only"]
  action -->|Other| reject
```

## What it is responsible for

- Validating paginated colleague lists via `chatColleaguesSchema`.
- Validating paginated group lists via `chatGroupsSchema`.
- Validating group membership snapshots with a non-negative `position` via `chatGroupSnapshotSchema`.
- Validating `add`, `remove` and `leave` membership commands via `chatParticipantCommandSchema`.
- Validating conversation participant rosters and capability flags (`canManage`, `canLeave`) via `chatParticipantsSchema`.

Authorisation checks, permission computation, membership storage and concurrency conflict resolution live in other packages.

## Processes it handles

- **Colleague and group lookup** checks strict `{ memberId, displayName }` and `{ groupId, name }` page rows paired with a nullable `next` cursor.
- **Group snapshot loading** checks group metadata, a non-negative integer `position` and the strict `members` array reused from `chatColleaguesSchema`.
- **Participant roster inspection** checks strict `{ memberId, displayName }` rows using `chatIdSchema`, positive integer `joinPosition` and `accessPosition` values and boolean `canManage` and `canLeave` flags.
- **Membership command submission** checks strict command variants for `add`, `remove` and `leave` keyed by `chatIdSchema` identifiers and a non-negative integer `expectedAccessPosition`.

## How to run or test it

Run typechecking for this package with the following command.

```bash
nice -n 10 npm run typecheck -w libs/protocol/chat/participants
```

This package has no separate Vitest test suite.

## Where to read more

- [README.robot.md](README.robot.md) for exact schemas, strictness rules, field types and verification details.
- [src/README.md](src/README.md) for the source folder guide.
