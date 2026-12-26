# Conversation records

## What this is

Identify a conversation and check that its saved history belongs to the right chat.
Each member can keep a separate read position and archive setting.

## Where it fits

This [Conversation events](../README.md) package checks data in memory.
[Protocol](../../../protocol/main/src/chat.ts) uses its identifiers on incoming requests.
[Membership](../membership/README.md) uses these IDs and modes when checking the audience.
The [event registry](../../main/src/registry.ts) uses the same rules during replay.
These checks make no calls to the event log or to OpenFGA, the access service.

```mermaid
flowchart LR
  protocol["Protocol<br/>request fields"] -.-> checks["Conversation records<br/>IDs and preferences"]
  members["Membership<br/>group and child checks"] -.-> checks
  checks -.-> envelope["Envelope<br/>principal and subject"]
  events["Events<br/>saved records"] -.-> checks
  store["Event Store<br/>checked writes"] -.-> events
  store -->|saves changes| log["NATS JetStream<br/>event log"]
```

## What it is responsible for

- Name the three conversation modes for direct chats, groups and assistant sessions.
- Reject identifiers that could change how the event log interprets a subject.
- Name the changes that start, update and close a conversation.
- Match a conversation ID to the stream that saved the event.
- Keep each read position and archive setting tied to the member's original join.

## Processes it handles

Before replay, the reader checks that the recorded member, conversation
and event subject agree. This prevents a preference from being applied to
a different member. The caller checks current access separately.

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

- [Field checks and limits](README.robot.md) describes the five public modules.
- [Source guide](src/README.md) links each responsibility to its check.
- [Event catalogue](../../../../docs/architecture/events.md) lists the changes saved in the log.
