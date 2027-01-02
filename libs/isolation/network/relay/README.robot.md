# Outbound connection relay

[Outbound connection relay](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/isolation-network-relay/models/egress-receipt` | [src/models/egress-receipt.model.ts](src/models/egress-receipt.model.ts) |
| `@opencrane/isolation-network-relay/receipt` | [src/egress-receipt.ts](src/egress-receipt.ts) |
| `@opencrane/isolation-network-relay` | [src/egress-relay.ts](src/egress-relay.ts) |
| `@opencrane/isolation-network-relay/types` | [src/egress-relay.types.ts](src/egress-relay.types.ts) |
| `@opencrane/isolation-network-relay/recovery` | [src/egress-startup.ts](src/egress-startup.ts) |

## Contract

- `RelayHost` lets the application supply the local listener. This library starts no listener
  or service of its own.
- `EgressRelayRegistry` keeps at most one access check in progress per relay and counts
  checking time against the lifetime of the result.
- `startEgress` recovers retained observations before new relays open. Callers waiting to save
  receipts share an unfinished batch.
- A close record describes the relay outcome and does not claim delivery to the remote
  application.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/isolation/network/relay
```
