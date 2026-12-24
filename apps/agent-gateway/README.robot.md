# Agent Gateway connections

## Startup and ownership

The [launcher](../../infra/dev-stack/private-services.ts) passes
`createRelayListener` as the `createListener` field of the
[relay host](../../libs/models/main/src/admission/egress-relay.types.ts).
The [models process](../server/src/models-main.ts) passes this host to
`startEgress` once [Budget](../budget/src/main.ts) holds the silo lease. There is no public route or
separate Kubernetes Service for these sockets.

## Gateway process

The [app entry point](src/main.ts) receives [gateway settings](../../libs/models/main/src/admission/gateway.types.ts).
Before launch, [Models](../../libs/models/main/src/admission/gateway.ts) verifies
the SHA-256 digest of the executable and writes the routes with mode `0600`.
The app starts that file directly with `-f` and the configuration path.
Only `PATH`, `NO_COLOR` and `RUST_LOG` enter the child environment.
The child has no standard input. Models reads stdout for usage, filters stderr
and waits for both the readiness endpoint and the request port.
Shutdown drains the output before the budget leader releases its lease.

## Tool permits

[startToolListener](src/tool-listener.ts) binds an unused loopback port.
It returns the address, a shutdown function and the three operations that
Approver may use to check the installed catalogue, bind the policy and issue
a permit. It keeps the receiver private. Only paths under `/dispatch/mcp/`
reach [the permit check](../../libs/models/main/src/mcp-dispatch-request.ts).
Other paths return `404`. Missing and invalid permits return `403`.
Shutdown interrupts incomplete requests and releases the port.

## Socket lifetime

[createRelayListener](src/relay-listener.ts) uses Node's TCP server.
`open()` binds port zero on `127.0.0.1`, waits for the listening event and
returns the assigned address as `host:port`. It releases the reference that
would keep Node alive. The caller owns shutdown even when binding fails.

The [registry](../../libs/models/main/src/admission/egress-relay.ts) checks
the permit, owns the accepted sockets and calls `close()` when the reservation
ends. A refused bind consumes the permit. Never reuse its address for a retry.

## Verification

The [launch test](test/launch.test.ts) rejects an unexpected binary before any
configuration is written. [Process tests](test/gateway-start.test.ts) check
readiness, usage and which startup failures an operator can see.
The [local test](test/relay-listener.test.ts) connects to the returned port,
checks the local address and requires a new connection to fail after shutdown.
[Relay tests](../../libs/models/main/test/egress-relay.test.ts) exercise
expiry, revocation and repeated use. The [packaging check](../../infra/package/runtime-context.test.mjs)
removes the listener from a copy of the runtime and expects the launcher import
check to fail.
