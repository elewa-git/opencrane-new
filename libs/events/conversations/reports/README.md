# Computer reports

## What this is

Name the reports an agent can send to a conversation from its Computer.
For example, a reader uses different names for the first piece of a reply
and the complete message.

## Where it fits

This [Events](../../README.md) package is a list of values used in the
browser and in the customer installation. [Protocol](../../../protocol/main/src/chat.ts)
uses them to recognise tool updates in chat. Importing the names
loads no validators and grants no right to write. The [registry](../../main/src/registry.ts)
also imports two private reports. They use the [turn checks](../turns/README.md)
and [event definitions](../../definitions/README.md).

```mermaid
flowchart LR
  computer["Computer<br/>saved reports"] -.-> reports
  server["Server<br/>turn checks"] -.-> reports["Computer reports<br/>saved names"]
  conversations["Conversations<br/>incoming reports"] -.-> reports
  events["Events<br/>conversation records"] -.-> private["Private reports<br/>loss and exit"]
  private -.-> reports
  private -.-> turns["Turns<br/>report fields"]
  private -.-> definitions["Definitions<br/>typed examples"]
  protocol["Protocol<br/>chat replies"] -.-> reports
```

## What it is responsible for

- Record the [kind and outcome](src/native.ts) of a refused Codex request without
  storing the arguments or treating refusal as permission.
- Share [failure reasons](src/bridge-failure-reason.ts) that leave out provider error text.
- Describe [command activity](src/command-activity-label.ts) without storing arguments.
- Give each reported change one name that survives replay.
- Describe the reports that tell Server when a private process exits or loses part of its reply.
- Distinguish a report about the agent's work from Server admitting a turn.
- Let a browser recognise a tool update without loading the event registry.

## Processes it handles

The agent reports that it started work. [Conversations](../../../conversations/reports/src/computer-report.schema.ts)
checks the report. [Server](../../../../apps/server/src/chat/reports.ts)
checks the turn before it writes to the conversation in NATS JetStream.
The Computer cannot report a turn admission on Server's behalf.

If the Computer restarts before Server saves the complete reply, it can report
the loss against the original conversation and turn. The
[private reports](src/private-reports.ts) record the identifiers without the missing text.

## How to run or test it

Run from the repository root. The [examples](../../../conversations/reports/test/report-events.test.ts)
check all thirteen report names against the registry and try a refused name.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-conversations-reports
nice -n 10 npx vitest run libs/conversations/reports/test/report-events.test.ts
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
