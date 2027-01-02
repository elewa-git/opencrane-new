# Hosted tool instances

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Hosted tool instances](../README.md) › Main

**Managing a running hosted tool**

Identify the signed-in member → **Check and save the request** → Stop the matching tool run

## What this is

A member may want to stop a tool that is running for their account, or check whether an
earlier stop worked. This guide covers who may do that and which worker may report on the
run. The checks also keep one member's account hidden from another.

## Where it fits

Server passes in the signed-in member and installation, then Ops picks up the saved request
and asks Isolation to stop the matching workload.

[Server](../../../../apps/server/src/integrations/README.md) supplies the signed-in
member and installation. A command checks access and appends one request to the
event log. [Ops](../../../../apps/ops/README.md) handles that saved request.
[Isolation](../../../isolation/README.md) can stop only the matching workload.

```mermaid
flowchart LR
  server["Server"] -->|Member and request| commands["Instance commands"]
  commands -->|Check current access| people["People"]
  commands -->|Record a stop request| log["Silo event log"]
  log -->|Deliver request| ops["Ops"]
  ops -->|Check the same run| stop["Stop handler"]
  stop -->|Match the Pod| isolation["Isolation"]
  stop -->|Record absence| log
```

### Business logic

- A request is accepted only after the silo, profile, worker and saved run have been checked
  together.
- A stop applies to the requested revision, and Ops confirms that it still names the same
  Pod before stopping anything.
- A worker's report must match its temporary pass and the current run, so late reports from
  a replaced worker are ignored.
- If a reply is lost, the member can look up the result with the original change reference
  without sending another stop.
- Refusals are reported without revealing another person's run.

## What it is responsible for

Check the silo, profile, worker and saved run together. Keep the history reader
private so a caller cannot skip the membership or worker checks. Report a
[refusal](../results/README.md) without giving away another person’s run.

## Processes it handles

**A member stops a tool.** Check the requested revision and save the stop
request. Ops confirms that the request still names the same Pod before stopping it.

**A worker reports a change.** Compare its temporary pass and the current run.
Ignore a late report for a replaced worker.

**A reply is lost.** Use the original change reference to look up the result
without sending another command.

## How to run or test it

Use the [local Server fixtures](../../../../apps/server/README.md) with
PostgreSQL, NATS and OpenFGA. From the repository root run

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-instances
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/instances/main/test
```

Use the authenticated member ID from the session and the checked
reference from the request. Read the result without issuing a new stop.

```ts
import { mcpInstanceChange } from '@opencrane/tools-instances/commands';

const receipt = await mcpInstanceChange(store, binding, memberId, reference, changeRef);
```

## Where to read more

See [the domain](../README.md), [source files](src/README.md),
[command examples](test/README.md) and [exact imports and checks](README.robot.md).
