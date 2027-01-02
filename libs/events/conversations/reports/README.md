# Computer reports

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Conversation events](../README.md) › Computer reports

**Reporting agent activity from a Computer**

Send agent activity report → **Check report name and turn** → Write record to event log

## What this is

Agents on a Computer report progress during work, separating early reply fragments from
finished messages. This package shares thirteen stable report names and safe labels across
browsers and installations without loading the event registry. Importing these values loads
no validators and grants no write permission.

## Where it fits

This [Events](../../README.md) package is a list of values used in the
browser and in the customer installation. [Protocol](../../../protocol/chat/feed/src/feed.ts)
uses them to recognise tool updates in chat. Importing the names
loads no validators and grants no right to write. The [registry](../../main/src/registry.ts)
uses [Conversation activity](../activity/README.md) to match the report names
to their stored records.

```mermaid
flowchart LR
  computer["Computer<br/>saved reports"] -.-> reports["Computer reports<br/>names and fields"]
  server["Server<br/>turn checks"] -.-> reports
  conversations["Conversations<br/>incoming reports"] -.-> reports
  events["Events<br/>conversation records"] -.-> reports
  activity["Activity<br/>saved commands and replies"] -.-> reports
  protocol["Protocol<br/>chat replies"] -.-> reports
```

### Business logic

- Command activity leaves out the command's arguments, and failure reasons leave out the
  provider's error text.
- A record of a refused Codex request leaves out its arguments and does not count as
  permission.
- If the Computer restarts before Server saves the complete reply, it can report the loss
  with the original conversation and turn identifiers but without the missing text.

## What it is responsible for

- Record the [kind and outcome](src/native.ts) of a refused Codex request without
  storing the arguments or treating refusal as permission.
- Give the Computer journal [types](src/report.types.ts) derived from the accepted values.
- Share [failure reasons](src/bridge-failure-reason.ts) that leave out provider error text.
- Describe [command activity](src/command-activity-label.ts) without storing arguments.
- Give each reported change one name that survives replay.
- Distinguish losing part of a reply from a private process exiting.
- Distinguish a report about the agent's work from Server admitting a turn.
- Let a browser recognise a tool update without loading the event registry.

## Processes it handles

The agent reports that it started work. [Conversations](../../../conversations/reports/src/computer-report.schema.ts)
checks the report. [Server](../../../../apps/server/src/chat/reports/reports.ts)
checks the turn before it writes to the conversation in NATS JetStream.
The Computer cannot report a turn admission on Server's behalf.

If the Computer restarts before Server saves the complete reply, it can report
the loss against the original conversation and turn. The
[private reports](../activity/src/private-reports.ts) record the identifiers without the missing text.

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
