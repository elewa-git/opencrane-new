# Hosted instance operations

## Direct imports

Import these operations from `@opencrane/tools-instances`. Keep
`src/mcp-instance.ts` private to commands and worker observations.

| Subpath | Responsibility |
| --- | --- |
| `/commands` | Check the member or administrator before reading or stopping a run. |
| `/stop` | Stop the requested instance after checking its current run. |
| `/observation` | Check a worker registration or record an observation. |

## Stopping an instance

[stopMcpInstanceHandler](src/mcp-stop.ts) checks that the stored request
matches the event and current run, including its Pod identity. A missing or stale
request performs no work. After Isolation stops the workload the handler checks
again before saving its absence. It rechecks after a conflicting append, up to
three attempts. [The Kubernetes tests](../../../../apps/ops/test/tools/cluster/mcp-personal-k3d.test.ts)
require a claimed secondary slot and `MCP_PERSONAL_K3D=1` for live workloads.

## Instance access

[Members and administrators](src/commands.ts) can recover an earlier
change by its original reference. A reference to another member's instance
does not grant access. [Worker reports](src/mcp-instance-observation.ts)
must match the saved run and the permission supplied by Server.

## Verification

The [tests](test/README.md) check private status, conflicts and command recovery.
[Dependency tests](../../../../scripts/dependency-graph.test.mjs) refuse a
second route to the history reader, including a forwarding export.
