# Conversation records

## What this is

Check who belongs to a conversation and what each member has read or archived.
A child conversation starts from a message in a parent chat. Its first participants
must already have joined that parent when someone posted the message.

## Where it fits

This [Conversation events](../README.md) package checks data in memory.
[Protocol](../../../protocol/main/src/chat.ts) uses its identifiers on incoming requests.
[Conversations](../../../conversations/main/src/participation/groups.ts) checks the group.
The [event registry](../../main/src/registry.ts) uses the same rules during replay.
These checks make no calls to the event log or to OpenFGA, the access service.

```mermaid
flowchart LR
  protocol["Protocol<br/>request fields"] -.-> checks["Conversation records<br/>IDs and participants"]
  chats["Conversations<br/>group commands"] -.-> checks
  events["Events<br/>saved records"] -.-> checks
  store["Event Store<br/>checked writes"] -.-> events
  store -->|saves changes| log["NATS JetStream<br/>event log"]
```

## What it is responsible for

- Name the three conversation modes for direct chats, groups and assistant sessions.
- Reject identifiers that could change how the event log interprets a subject.
- Check that the creator is one of the two different people in a direct chat.
- Require distinct people, including the creator, when a group starts.
- Check the order of the joins, message and request that created a child conversation.
- Keep each read position and archive setting tied to the member's original join.

## Processes it handles

When a member starts a group, the command allows at most 97 people. This leaves
room for the other three entries in one OpenFGA write. The event reader still
accepts older groups with up to 100 people so that a replay can rebuild their history.
The caller must separately check that the member can perform the requested action.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations
nice -n 10 npx vitest run tests/events/people/test/group-mode.test.ts tests/events/children/test/shared-child.test.ts
```

Import the check for the fields you need. For example, a space is invalid in a chat ID.

```ts
import { chatIdSchema } from '@opencrane/events-conversations/ids';

const valid = chatIdSchema.safeParse('team_1');
const refused = chatIdSchema.safeParse('team 1');
```

## Where to read more

- [Field checks and limits](README.robot.md) describes the four public modules.
- [Source guide](src/README.md) links each responsibility to its check.
- [Event catalogue](../../../../docs/architecture/events.md) lists the changes saved in the log.
