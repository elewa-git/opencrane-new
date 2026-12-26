# Tool server instances

## What this is

Check start requests, worker observations and stops for one run of a tool server.
An instance is a member's copy of a tool server. Its run number distinguishes
a restart from a delayed report about the previous run.

## Where it fits

These [Tool events](../README.md) run in memory. [Tools](../../../tools/instances/main/src/README.md)
writes requests and worker reports. The [event parser](../../main/src/parse.ts) checks them
before [the projection](../../../projections/main/src/mcp-instances.ts) rebuilds the status.
[Server](../../../../apps/server/src/integrations/instances/instance-worker.ts) records observations.
[Ops](../../../../apps/ops/src/worker.ts) runs the worker that stops Pods.

```mermaid
flowchart LR
  commands["Tool commands"] -.-> records["Instance checks"]
  worker["Ops stop worker"] -.-> commands
  server["Server observations"] -.-> commands
  reader["Event parser"] -.-> records
  status["Instance status"] -.-> records
  records -.-> fields["Identifiers and event definitions"]
  records -.-> envelope["Event writer and stream"]
```

## What it is responsible for

- Check the member's connection, access generation, workload and start deadline.
- Require the correct writer and run identity for a saved stop or observation.
- Keep the recorded state uncertain when a worker cannot find the Pod.

## Processes it handles

Starting a server records the intended workload and the access used. A worker
can report what it observes for that run. A stop names the earlier start,
the requester and the revision they saw. A missing Pod alone cannot confirm
that the requested stop succeeded.

The checks start no process and contact no cluster.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-instances
nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test/mcp-instance.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/tools/mcp-kubernetes.test.ts
```

Check the fields of an owner's stop request.

```ts
import { McpStopReason, mcpInstanceStopSchema } from '@opencrane/events-tools-instances';

const request = {
  instanceId: 'a'.repeat(64), runGeneration: 1, startChangeRef: 'start',
  changeRef: 'stop', expectedSequence: 1, requestedBy: 'alice', reason: McpStopReason.Owner,
};
const stop = mcpInstanceStopSchema.parse(request);
```

## Where to read more

- [Record contracts](README.robot.md) explains the timing and identity checks.
- [Source guide](src/README.md) identifies the schemas and their callers.
- [Tool registration](../registration/README.md) covers the address or image selected at setup.
