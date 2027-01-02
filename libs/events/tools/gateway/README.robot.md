# Gateway configuration records

Use `GatewayEventType` from `@opencrane/events-tools-gateway` to select a
request, a process observation or a server receipt. The observation records
`gatewayLoaded` only after the running process answers for that generation.

## Requested routes

Import the [checks](src/gateway-configuration.ts) from `@opencrane/events-tools-gateway`.
`gateway.configuration_requested` carries a positive generation, a change reference,
renderer version `1`, up to 1,000 members and the record digest. Each member
needs a reviewed entry, its change reference, a positive source sequence and a
digest of its rendered fragment. [Shared field checks](../../fields/src/fields.ts) require non-empty
references and 64 lower-case hexadecimal characters in every digest.

## Gateway load observations

Import [`GatewayAcknowledgement`](src/gateway-configuration.types.ts) from
`@opencrane/events-tools-gateway/types`. It carries the requested
generation, digest and members together with the current stream position.
The process keeps it in memory. A gateway restart clears that confirmation.
A reader still has to check the current process before a call.

`gateway.configuration_observed` records generation, recordDigest, configDigest,
processRef, outcome (`loaded`) and observedAt on `gateway-config-<silo>`.
Only a matching live response supplies this evidence. The record alone grants no permission.

## Per-server gateway receipts

`mcp.configuration_observed` uses a strict schema in `gateway-configuration.ts`.
It records serverId, changeRef, reviewRevision, fragmentDigest, sourceSequence,
generation, recordDigest, configDigest, processRef and observedAt. These are saved
configuration references, with no request bodies or credentials. The event parser
requires the matching MCP subject. This receipt grants no call permission.
