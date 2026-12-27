# Network addresses

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Network checks](../README.md) › Network addresses

Receive a remote destination -> **Validate the HTTPS URL and public IP** -> Open the outbound connection

## What this is

Services that accept remote endpoints or resolve DNS names can be directed at loopback, private, or reserved network ranges. `@opencrane/isolation-network-addresses` provides one shared address policy that parses direct HTTPS URLs and checks whether resolved IPv4 and IPv6 addresses are public.

Registration, OAuth, server tool setup, `@opencrane/isolation-network-https`, and `@opencrane/isolation-network-egress` call this package and receive either a validated `URL` or a boolean public-address verdict before any socket opens.

## Where it fits

```mermaid
flowchart LR
  Setup["Registration, OAuth, server setup"] -.-> Addr["@opencrane/isolation-network-addresses"]
  Https["@opencrane/isolation-network-https"] -.-> Addr
  Egress["@opencrane/isolation-network-egress"] -.-> Addr
  Setup -->|parse URL and check IP| Addr
  Https -->|check endpoint and DNS answers| Addr
  Egress -->|check resolved IPs| Addr
```

### Business logic

Every outbound URL must parse as an admitted direct HTTPS endpoint, and every resolved IP address must belong to public routable space. IPv4 addresses must avoid all non-public special-purpose ranges, and IPv6 addresses must expand cleanly into eight numeric groups within public global unicast space outside reserved subranges.

```mermaid
flowchart TD
  Start["Input received"] --> Kind{"URL or DNS address"}
  Kind -->|URL string| UrlCheck{"Valid direct HTTPS endpoint"}
  UrlCheck -->|Yes| ReturnUrl["Return URL"]
  UrlCheck -->|No| RejectUrl["Throw validation error"]
  Kind -->|DNS address| Family{"IPv4 or IPv6"}
  Family -->|IPv4| V4Check{"Avoids all non-public special-purpose ranges"}
  V4Check -->|Yes| Allow["Return true"]
  V4Check -->|No| Refuse["Return false"]
  Family -->|IPv6| V6Expand{"Valid eight-group public global unicast outside reserved subranges"}
  V6Expand -->|Yes| Allow
  V6Expand -->|No| Refuse
```

## What it is responsible for

- Parsing a single direct HTTPS endpoint admitted by the transport via `remoteEndpoint`.
- Checking whether a resolved IPv4 or IPv6 address is safe for an outbound connection via `isPublicAddress`.
- Leaving DNS resolution, network I/O, permission decisions, and connection lifetime to the caller.

## Processes it handles

1. Endpoint parsing takes a raw locator string and returns a verified `URL` for direct HTTPS transport.
2. IPv4 screening checks a resolved IPv4 address against non-public special-purpose ranges.
3. IPv6 screening expands a valid IPv6 address into eight numeric groups and verifies public global unicast membership outside reserved subranges.

## How to run or test it

Run the package typecheck from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-addresses
```

## Where to read more

- [Technical guide](README.robot.md) for exact exports, signatures, and verification.
- [Source folder guide](src/README.md) for the implementation file [address-policy.ts](src/address-policy.ts).
- [Network checks](../README.md) for the parent network folder.
