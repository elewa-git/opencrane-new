# Egress checks

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Network checks](../README.md) › Egress checks

Approve silo domains -> **Verify TLS hostname, public IPs, and dial** -> Relay socket traffic

## What this is

An outbound TLS tunnel can present a mismatched server name in its opening handshake or resolve to a private network address. `@opencrane/isolation-network-egress` reads the saved domain allowlist for a silo from the event store, verifies the first TLS ClientHello message matches the approved host, resolves every IP address, and connects directly to the first checked public address.

Models and the gateway call this package to load silo domain rules and guard outbound sockets, while the admin egress page uses the same domain reader to display the saved list. Callers receive either the exact domain allowlist at the check position or an open outbound socket with buffered ClientHello bytes ready for relay.

## Where it fits

```mermaid
flowchart LR
  Models["Models and gateway"] -.-> Guard["@opencrane/isolation-network-egress/guard"]
  Models -.-> Domains["@opencrane/isolation-network-egress/domains"]
  Admin["Admin egress page"] -.-> Domains
  Guard -.-> Addr["@opencrane/isolation-network-addresses"]
  Models -->|readEgressDomains| Domains
  Admin -->|readEgressDomains| Domains
  Models -->|connectEgressDestination| Guard
  Guard -->|check resolved IPs| Addr
  Domains -->|read stream at position| Store["EventStore"]
```

### Business logic

Domain policy reads return the saved list at the exact event stream position used for one connection check. Outbound socket guards validate the destination against `egressDestinationSchema`, require a single exact server name with clean extensions in the first TLS ClientHello record, resolve every address before deadline or client close, refuse the whole set if any resolved IP is non-public, and dial the first checked numeric address directly. Both ends are destroyed on any failure.

```mermaid
flowchart TD
  Start["connectEgressDestination called"] --> Dest{"Destination passes egressDestinationSchema"}
  Dest -->|No| Destroy["Destroy socket ends"]
  Dest -->|Yes| Hello{"First TLS ClientHello has one exact matching host and valid extensions"}
  Hello -->|No| Destroy
  Hello -->|Yes| Pause["Pause socket and keep buffered bytes"]
  Pause --> Resolve{"DNS resolves all addresses before deadline or close"}
  Resolve -->|No| Destroy
  Resolve -->|Yes| AllPub{"Every resolved IP is public"}
  AllPub -->|No| Destroy
  AllPub -->|Yes| Dial["Connect directly to first numeric IP"]
  Dial --> Ok{"Socket connected"}
  Ok -->|Yes| Ready["Return outbound socket and buffered bytes"]
  Ok -->|No| Destroy
```

## What it is responsible for

- Reading the saved web domain allowlist for one silo at the stream position used for a connection check via `readEgressDomains`.
- Validating the first TLS ClientHello record internally via [egress-client-hello.ts](src/egress-client-hello.ts), keeping malformed handshake bytes out of error reports.
- Resolving every IP address for the approved host and refusing the full result set if any address is unsafe.
- Connecting directly to the checked numeric address with no second DNS lookup via `connectEgressDestination` and `systemTransport`.
- Destroying both socket ends when validation, DNS lookup, or connection fails.
- Leaving domain saving, permission approval, and post-connect traffic relay to the caller.

## Processes it handles

1. Domain policy lookup reads one silo's saved domain list from the supplied `EventStore` within the given deadline at the stream position used for the check.
2. ClientHello inspection validates the full opening TLS record, rejects repeated extensions and hidden or missing server names, requires one server name matching the approved host, pauses the incoming socket, and returns the buffered bytes.
3. Egress connection setup validates the destination, runs DNS resolution until completion, close, or deadline, checks every address through `@opencrane/isolation-network-addresses`, and connects to the first checked numeric IP.

## How to run or test it

Run the package typecheck from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-egress
```

Run the egress socket and relay tests from the repository root with local sockets available.

```sh
nice -n 10 npx vitest run tests/integration/models/egress/test/egress-guard.test.ts
```

```sh
nice -n 10 npx vitest run tests/integration/models/egress/test/egress-guard.test.ts tests/integration/models/egress/test/egress-relay.test.ts
```

## Where to read more

- [Technical guide](README.robot.md) for subpath exports, signatures, and private module boundaries.
- [Source folder guide](src/README.md) for [egress-domains.ts](src/egress-domains.ts), [egress-guard.ts](src/egress-guard.ts), and [egress-client-hello.ts](src/egress-client-hello.ts).
- [Network addresses](../addresses/README.md) for public IP validation rules.
- [Network checks](../README.md) for the parent network folder.
