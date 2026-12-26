# Hosted tool instances

## What this is

Check who can inspect or stop a hosted tool and which worker may report on its current run.
A member can check an earlier request without repeating a stop or learning about
another member’s account.

## Where it fits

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
