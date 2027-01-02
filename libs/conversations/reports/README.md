# Computer reports in a conversation

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Computer reports in a conversation

**Saving Computer updates in a chat**

Check the report → **Verify the admitted turn** → Select fields and save

## What this is

A Computer sends reports during a chat about its progress, tool calls, failures and answers.
A faulty report could put wrong details into the conversation history, so Server uses this
library to check each one. The library also selects the fields that Server can save once it
has verified the turn.

## Where it fits

The [Server bridge](../../../apps/server/src/chat/bridge.ts) receives a
[frame](../frames/README.md). [Server](../../../apps/server/src/chat/reports/reports.ts)
checks the report, verifies the admitted turn and saves the event. This
part of [Conversations](../README.md) runs in Server and needs no connection
to the event store. The [event catalogue](../../events/conversations/reports/README.md)
names the report types shared with the browser.
[Activity](../../events/conversations/activity/README.md) checks command labels and native refusals.

```mermaid
flowchart LR
  computer["Computer"] -->|report| server["Server bridge"]
  server -.-> reports["Conversations · Reports"]
  reports -.-> types["Events · report types"]
  reports -.-> fields["Events · turns, activity and fields"]
  server -->|save after access checks| store["Event Store"]
```

### Business logic

- Server checks the report and confirms the admitted turn before it selects fields to store.
- The saved fields use the assistant ID from the trusted connection.

## What it is responsible for

- Validate the sequence, turn, identifiers and fields for each kind of report.
- Keep the field order used when comparing a repeated report.
- Select what the conversation can retain. A command preview, for example,
  can appear only when the Computer supplied one.

## Processes it handles

A Computer can send a reply in several pieces. Server checks each piece
before combining it with the preceding text. Both a single piece and the
combined report must stay within the same text limit. The saved event
contains the reply text alongside its message, turn and conversation IDs.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/conversations-reports
nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/reports/test/
```

Check the report first. Only after checking the turn may the caller select
fields with the assistant ID from the trusted connection.

```ts
import { reportData } from '@opencrane/conversations-reports';
import { reportSchema } from '@opencrane/conversations-reports/schema';

const report = reportSchema.parse(frame);
const data = reportData(report, assistantId);
```

## Where to read more

See the [validator and field selection](src/README.md), the
[examples](test/README.md), [exact contract](README.robot.md)
and [Server checks](../../../apps/server/src/chat/README.robot.md).
