# Catalogue and publication

## Remote catalogue

Import `remoteRequest`, `version` and the `RemoteNetwork` type from `@opencrane/tools-catalogue`.
[remote.ts](src/remote.ts) accepts `server/discover` and `tools/list`.
It supplies the protocol version and a new request id. Discovery passes no caller
headers or credentials. Requests have a 1 MiB limit. Replies have a 4 MiB limit.
The reply must decode as UTF-8 and pass the strict JSON checks, including the
request id. The caller receives `resultJson`.

Models provides `prepareRemote` and `exchangeRemote`. Tools validates the inventory.
Server manages catalogue freshness. See the [inventory tests](../../../apps/server/test/inventory.test.ts)
and [local discovery tests](../../../infra/dev-stack/stage-b-local.test.ts).

## Gateway preparation

[prepareGatewayConfigurationHandler](src/gateway-configuration.ts)
registers `prepare-gateway-configuration` for the dispatcher. It checks the event
type, publication data, silo, subject and complete saved event. One existing
whole-stream read checks the publication. Preparation shares the
`gateway-configuration:<silo>` database lock with delivery.

The handler uses the job deadline or a 60-second default and observes cancellation.
Acquiring the lock has a one-second limit. A withdrawn publication can make
preparation unavailable. Other failures return a fixed error for retry.
The [gateway tests](../../../apps/ops/test/gateway-configuration.test.ts) need
a disposable NATS server and a PostgreSQL admin URL in `PG_TEST_URL`.

## Reviewing a catalogue

[discoverInventory](src/inventory.ts) checks at most ten pages. The first request
sets the start for every expiry, capped at five minutes. Repeated cursors,
duplicate accepted names or an oversized inventory fail the request.
[Hosted capture](src/hosted/hosted-capture.ts) uses the supplied trusted transport
and rechecks the exact Pod run and admission before saving a catalogue.
The [capture tests](../../../apps/server/test/hosted-capture.test.ts) supply this
transport. Production hosted discovery remains unavailable.

## Stopping an instance

[stopMcpInstanceHandler](src/instances/mcp-stop.ts) checks that the stored request
matches the event and current run, including its Pod identity. A missing or stale
request performs no work. After Isolation stops the workload the handler checks
again before saving its absence. It rechecks after a conflicting append, up to
three attempts. [The Kubernetes tests](../../../apps/ops/test/mcp-personal-k3d.test.ts)
require a claimed secondary slot and `MCP_PERSONAL_K3D=1` for live workloads.

## Keeping the catalogue current

The [watch](src/mcp-catalogue-watch.ts) runs through [Server](../../../apps/server/src/integrations/remote-catalogue-watch.ts).
It keeps a new server unavailable until its first successful check.
The [gateway worker](src/gateway-configuration-worker.ts) checks leadership and
the latest saved request before asking [Models](../../models/main/src/gateway-delivery.ts)
to deliver it. See the [catalogue timing rules](../../models/main/README.robot.md#catalogue-watch-and-dispatch-holds-48-pr-3b-first-split).

## Requesting a tool

The [Server routes](../../../apps/server/src/integrations/addon-requests.ts)
pass requests and decisions to [Tools](src/addon-requests.ts).
The [Memory installer](src/memory-policy.ts) resumes an interrupted setup and
leaves later administrator decisions in place.

## Instance access

[Members and administrators](src/instances/mcp-instance.ts) can recover an earlier
change by its original reference. A reference to another member's instance
does not grant access. [Worker reports](src/instances/mcp-instance-observation.ts)
must match the saved run and the permission supplied by Server.
