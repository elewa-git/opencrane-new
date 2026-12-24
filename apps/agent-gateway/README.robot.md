# Agent Gateway connections

## Startup and ownership

The [launcher](../../infra/dev-stack/private-services.ts) passes
`createRelayListener` as the `createListener` field of the
[relay host](../../libs/models/main/src/admission/egress-relay.types.ts).
The [budget leader](../server/src/models-main.ts) passes this host to
`startEgress` after obtaining the silo lease. There is no public route or
separate Kubernetes Service for these sockets.

## Socket lifetime

[createRelayListener](src/relay-listener.ts) uses Node's TCP server.
`open()` binds port zero on `127.0.0.1`, waits for the listening event and
returns the assigned address as `host:port`. It releases the reference that
would keep Node alive. The caller owns shutdown even when binding fails.

The [registry](../../libs/models/main/src/admission/egress-relay.ts) checks
the permit, owns the accepted sockets and calls `close()` when the reservation
ends. A refused bind consumes the permit. Never reuse its address for a retry.

## Verification

The [local test](test/relay-listener.test.ts) connects to the returned port,
checks the local address and requires a new connection to fail after shutdown.
[Relay tests](../../libs/models/main/test/egress-relay.test.ts) exercise
expiry, revocation and repeated use. The [packaging check](../../infra/package/runtime-context.test.mjs)
removes the listener from a copy of the runtime and expects the launcher import
check to fail.
