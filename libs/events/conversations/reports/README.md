# Computer reports

## What this is

Name the reports an agent can send to a conversation from its Computer.
For example, a reader uses different names for the first piece of a reply
and the complete message.

## Where it fits

This [Events](../../README.md) package is a list of values used in the
browser and in the customer installation. [Protocol](../../../protocol/main/src/chat.ts)
uses them to recognise tool updates in chat. The package has no runtime dependencies.
Importing the names opens no connection and grants no right to write.

```mermaid
flowchart LR
  server["Server<br/>turn checks"] -.-> reports["Computer reports<br/>saved names"]
  conversations["Conversations<br/>incoming reports"] -.-> reports
  events["Events<br/>conversation records"] -.-> reports
  protocol["Protocol<br/>chat replies"] -.-> reports
```

## What it is responsible for

- Give each reported change one name that survives replay.
- Distinguish a report about the agent's work from Server admitting a turn.
- Let a browser recognise a tool update without loading the event registry.

## Processes it handles

The agent reports that it started work. [Conversations](../../../conversations/main/src/turns/computer-report.schema.ts)
checks the report. [Server](../../../../apps/server/src/chat/reports.ts)
checks the turn before it writes to the conversation in NATS JetStream.
The Computer cannot report a turn admission on Server's behalf.

## How to run or test it

Run from the repository root. The [examples](../../../../apps/server/test/report-events.test.ts)
check all thirteen report names against the registry and try a refused name.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations-reports
nice -n 10 npx vitest run apps/server/test/report-events.test.ts
```

To recognise a complete reply, compare the checked report's type with
the value below.

```ts
import { ComputerReportType } from '@opencrane/events-conversations-reports';

const completed = ComputerReportType.MessageCompleted;
```

## Where to read more

- [Report contracts](README.robot.md) explains which history each name belongs to.
- [Conversation events](../README.md) connects the package to its callers.
- [Event catalogue](../../../../docs/architecture/events.md) lists the work that follows each record.
