# Conversation membership

## What this is

Check the creation and membership of direct chats, groups and shared child conversations.
A record keeps the original audience so a reader can rebuild it even after
a team changes.

## Where it fits

These [conversation events](../README.md) describe direct chats, groups, shared
children and assistant sessions. [Conversations](../../../conversations/main/README.md)
uses the saved audience to work out participation. The
[event registry](../../main/src/registry.ts) checks the recorded join and choices.
[Projections](../../../projections/main/src/conversation-list-state.ts)
rebuilds the list of chats for each member, keeping separate joins apart.

```mermaid
flowchart LR
  participation["Conversation history"] -.-> membership["Membership records"]
  lists["Chat list projection"] -.-> membership
  registry["Event registry"] -.-> membership
  membership -.-> chats["Conversation IDs and modes"]
  membership -.-> fields["Shared identifiers"]
```

## What it is responsible for

- Require two distinct participants in a direct chat and include the creator in every group.
- Check the original members and keep earlier assistant sessions readable.
- Read a shared child's initial audience from the recorded joins.
- Identify the people involved in a join, removal or closure.
- Check the archive setting or last read position for the recorded membership.

## Processes it handles

For a new group, the command allows at most 97 people to leave room for three
other entries in one OpenFGA write. The event reader accepts older groups of
up to 100 people. Initial joins in a child chat must precede the parent message.

A caller validates the creation record and reads the original participant IDs.
A later record can describe who joined or left. Someone who rejoins gets
a new join ID so old choices do not carry over. The caller checks current access
separately. These checks run in memory and start no services.

## How to run or test it

Read the creator of an earlier assistant session that omitted its mode.

```ts
import {
  conversationCreatedDataSchema,
  conversationParticipantIds,
} from '@opencrane/events-conversations-membership';

const saved = { conversationId: 'conv_1', assistantId: 'asst_1', createdBy: 'mem_1' };
const conversation = conversationCreatedDataSchema.parse(saved);
const members = conversationParticipantIds(conversation);
```

From the repository root, check the package and shared examples.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations-membership
nice -n 10 npx vitest run --maxWorkers=1 libs/events/conversations/membership/test
nice -n 10 npx vitest run --maxWorkers=1 tests/events/people/test/group-mode.test.ts
nice -n 10 npx vitest run --maxWorkers=1 tests/events/children/test/shared-child.test.ts
```

## Where to read more

- [Membership contracts](README.robot.md) lists the named checks.
- [Preference checks](test/README.md) show which fields belong to a particular join.
- [Source guide](src/README.md) links the implementation and its callers.
- [Conversation fields](../main/README.md) explains conversation IDs and modes.
