# Personal tool instances

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool instances](../../README.md) › [Main](../README.md) › Personal tool instances

**Managing a running hosted tool**

Check the member's access → **Process the stop request** → Record the stopped run's absence

Stopping a tool can take time, and a new run may begin before the old request is finished.
This code checks the caller, saves the request and follows it through to the right workload.
A later run stays independent of an earlier stop.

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

The instance routes serve status and change requests, worker routes accept reports for a
specific Pod, and Ops supplies the stop handler with Isolation and the event store.

The [instance routes](../../../../../apps/server/src/integrations/instances/instance-routes.ts)
serve status and change requests. The [worker routes](../../../../../apps/server/src/integrations/instances/instance-worker.ts)
accept observations for a specific Pod. The [Ops worker](../../../../../apps/ops/src/worker.ts) supplies
[Isolation](../../../../isolation/README.md) and the event store.
A delayed stop never records an absence for a replacement run.

### Business logic

```mermaid
flowchart TD
  decision{"Is it still the same run?"} -->|Yes| yesPath["Record its absence"]
  decision -->|No| noPath["Leave the replacement's record alone"]
```

- Access is checked before status is returned or a stop is accepted.
- A worker's report counts only when the worker and run match the saved record.
- The run is checked again after Kubernetes replies, so a delayed stop never records a
  replacement as absent.

<details>
<summary>Technical details</summary>

A member can stop their own running tool server. A later run must stay independent.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/tools/cluster/mcp-personal-k3d.test.ts`
from the repository root. See the [live test requirements](../README.robot.md#stopping-an-instance).
