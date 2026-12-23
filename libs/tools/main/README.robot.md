# Tools and accounts contracts

## Remote catalogue

Import `remoteRequest`, `version` and the `RemoteNetwork` type from `@opencrane/tools`.
[remote.ts](src/catalogue/remote.ts) accepts `server/discover` and `tools/list`.
It supplies the protocol version and a new request id. Discovery passes no caller
headers or credentials. Requests have a 1 MiB limit. Replies have a 4 MiB limit.
The reply must decode as UTF-8 and pass the strict JSON checks, including the
request id. The caller receives `resultJson`.

Models provides `prepareRemote` and `exchangeRemote`. The server still validates the
inventory and manages catalogue freshness. See the [inventory tests](../../../apps/server/test/inventory.test.ts)
and [local discovery tests](../../../infra/dev-stack/stage-b-local.test.ts).

## Gateway preparation

[prepareGatewayConfigurationHandler](src/catalogue/gateway-configuration.ts)
registers `prepare-gateway-configuration` for the dispatcher. It checks the event
type, publication data, silo, subject and complete saved event. One existing
whole-stream read checks the publication. Preparation shares the
`gateway-configuration:<silo>` database lock with delivery.

The handler uses the job deadline or a 60-second default and observes cancellation.
Acquiring the lock has a one-second limit. A withdrawn publication can make
preparation unavailable. Other failures return a fixed error for retry.
The [gateway tests](../../../apps/ops/test/gateway-configuration.test.ts) need
a disposable NATS server and a PostgreSQL admin URL in `PG_TEST_URL`.

## Personal renewal

[prepareOAuthToolServers](src/accounts/prepare-oauth-tool-servers.ts) accepts
the servers, requester id and an optional renewal operation supplied by the caller.
It keeps the original order, logs failures and omits only the affected servers.
The remaining entries still require the normal access checks. Renewal takes
place outside the one-second tool read limit in the server.
See the [bridge tests](../../../apps/server/test/bridge-turn-tools.test.ts).
