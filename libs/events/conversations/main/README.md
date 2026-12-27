# Conversation records

## What this is

Check conversation identifiers, saved event subjects and member preferences.
Confirm who changed an archive setting or read position before replaying it.

## Where it fits

This [Conversation events](../README.md) package checks data in memory.
[Protocol](../../../protocol/main/src/chat.ts) uses its identifiers on incoming requests.
[Membership](../membership/README.md) uses these IDs and modes when checking the audience.
The [event parser](../../main/src/parse.ts) checks who issued a preference command.
Membership checks the saved fields, including which join they refer to.
These checks make no calls to the event log or to OpenFGA, the access service.

```mermaid
flowchart LR
  protocol["Protocol<br/>request fields"] -.-> checks["Conversation records<br/>IDs and subjects"]
  members["Membership<br/>audience and preferences"] -.-> checks
  checks -.-> envelope["Envelope<br/>principal and subject"]
  events["Event parser"] -.-> checks
  events -.-> members
  store["Event Store<br/>checked writes"] -.-> events
  store -->|saves changes| log["NATS JetStream<br/>event log"]
```

## What it is responsible for

- Name the three conversation modes for direct chats, groups and assistant sessions.
- Reject identifiers that could change how the event log interprets a subject.
- Name the changes that start, update and close a conversation.
- Match a conversation ID to the stream that saved the event.
- Name the stream for a member’s archive and read choices. Match a saved
  command to the person whose setting it changes.

## Processes it handles

Before replay, the reader checks that the recorded member, conversation
and event subject agree. This prevents a preference from being applied to
a different member. The caller checks current access separately.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations
nice -n 10 npx vitest run libs/events/conversations/main/test
```

Import the check for the fields you need. For example, a space is invalid in a chat ID.

```ts
import { chatIdSchema } from '@opencrane/events-conversations/ids';

const valid = chatIdSchema.safeParse('team_1');
const refused = chatIdSchema.safeParse('team 1');
```

## Where to read more

- [Field checks and limits](README.robot.md) covers IDs, modes, names and subjects.
- [Identity checks](test/README.md) cover conversation subjects and preference authors.
- [Source guide](src/README.md) links each responsibility to its check.
- [Event catalogue](../../../../docs/architecture/events.md) lists the changes saved in the log.
