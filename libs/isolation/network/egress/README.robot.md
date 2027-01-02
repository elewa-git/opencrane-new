# Egress technical guide

Package `@opencrane/isolation-network-egress` provides silo domain allowlist reads and guarded outbound socket setup for approved destinations.

## Public exports

| Subpath | Source file | Symbols |
| --- | --- | --- |
| `/domains` | [src/egress-domains.ts](src/egress-domains.ts) | `readEgressDomains` |
| `/guard` | [src/egress-guard.ts](src/egress-guard.ts) | `EgressTransport`, `systemTransport`, `connectEgressDestination` |

[src/egress-client-hello.ts](src/egress-client-hello.ts) is private to this package with no public export.

## Contracts and inputs

```ts
export async function readEgressDomains(store: EventStore, silo: string, deadline: number)
export type EgressTransport
export const systemTransport: EgressTransport
export async function connectEgressDestination(incoming: Socket, ...)
```

- `readEgressDomains(store, silo, deadline)` reads the saved website list for one silo from `store` at the latest stream position used for the connection check.
- `systemTransport` pairs `resolveAll` (fetches every DNS answer so unsafe sets can be refused as a whole) with `connectAddress` (dials a checked numeric IP with no second name lookup).
- `connectEgressDestination` validates the destination with `egressDestinationSchema`, inspects the opening TLS ClientHello via internal `readEgressHello(socket, host, signal)`, resolves every address with cancellation on client close or lookup deadline, verifies all addresses are public, connects to the first checked IP, and destroys both socket ends on failure.
- Internal `readEgressHello` validates the complete opening TLS handshake, requires one server name matching the approved host, rejects repeated extensions and hidden or missing server names, excludes malformed handshake bytes from error reports, pauses the socket after checking the first TLS record, and returns all buffered bytes.

## Limitations

- Exposes subpath exports `/domains` and `/guard` with no package root export.
- Leaves domain writes, permission approvals, and socket relay lifetime to the caller.
- Socket tests require local sockets available when run from the repository root.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-egress
```

```sh
nice -n 10 npx vitest run tests/integration/models/egress/test/egress-guard.test.ts
```

```sh
nice -n 10 npx vitest run tests/integration/models/egress/test/egress-guard.test.ts tests/integration/models/egress/test/egress-relay.test.ts
```

## Local files

- [README.md](README.md)
- [src/README.md](src/README.md)
- [src/egress-domains.ts](src/egress-domains.ts)
- [src/egress-guard.ts](src/egress-guard.ts)
- [src/egress-client-hello.ts](src/egress-client-hello.ts)
- [../addresses/README.robot.md](../addresses/README.robot.md)
