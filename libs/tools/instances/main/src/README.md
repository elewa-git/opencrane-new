# Personal tool instances

A member can stop their own running tool server. A later run must stay independent.

## What it is responsible for

Check the caller’s access before returning status or accepting a stop request.
Match the worker and run before accepting a report about a workload.

## Main files

- [Instance results](../../results/README.md) identify the refusal without exposing private details.
- [commands.ts](commands.ts) checks requests from members and administrators.
- [mcp-instance.ts](mcp-instance.ts) privately rebuilds one run and verifies the supplied reference.
- [mcp-instance-observation.ts](mcp-instance-observation.ts) checks a worker against the saved run.
- [mcp-stop.ts](mcp-stop.ts) handles a stop request and checks the run again after Kubernetes replies.

## How it connects

The [instance routes](../../../../../apps/server/src/integrations/instances/instance-routes.ts)
serve status and change requests. The [worker routes](../../../../../apps/server/src/integrations/instances/instance-worker.ts)
accept observations for a specific Pod. The [Ops worker](../../../../../apps/ops/src/worker.ts) supplies
[Isolation](../../../../isolation/README.md) and the event store.
A delayed stop never records an absence for a replacement run.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/tools/cluster/mcp-personal-k3d.test.ts`
from the repository root. See the [live test requirements](../README.robot.md#stopping-an-instance).
