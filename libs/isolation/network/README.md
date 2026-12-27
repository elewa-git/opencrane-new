# Network checks

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Network checks

Approve a destination -> **Check addresses, HTTPS, and egress** -> Transfer data

## Purpose

Outbound requests and socket relays risk reaching internal networks or an unapproved host if a URL, DNS answer, or TLS handshake goes unchecked. This folder groups the four network isolation packages that validate HTTPS endpoints, public IP ranges, pinned HTTPS requests, silo egress sockets and permitted egress relays.

## Main packages

- [Network addresses](addresses/README.md) (`@opencrane/isolation-network-addresses`) validates direct HTTPS endpoints and public IPv4 and IPv6 addresses.
- [Remote HTTPS requests](https/README.md) (`@opencrane/isolation-network-https`) resolves and pins a verified public address, verifies the original hostname certificate, and limits a single HTTPS POST exchange.
- [Egress checks](egress/README.md) (`@opencrane/isolation-network-egress`) reads saved silo domain lists, checks the first TLS ClientHello hostname, verifies all resolved addresses, and opens a socket to the first checked public IP.
- [Egress relay](relay/README.md) carries permitted outbound connections while access stays current, ends them when access expires or is revoked and recovers close records for the event store.

## Boundaries

The address, HTTPS and egress check packages validate the supplied address and the start of the encrypted connection. [Egress relay](relay/README.md) owns active permits, connection closing and receipt recovery. The host supplied by Agent Gateway starts the local network listener, and callers own permission decisions and domain storage writes.

## Callers

- Registration, OAuth, and server tool setup use `@opencrane/isolation-network-addresses` to check endpoints and resolved addresses.
- Tool accounts and catalogue discovery use `@opencrane/isolation-network-https` for sign-in and tool descriptions.
- Models and the gateway use `@opencrane/isolation-network-egress` for domain allowlist lookups and outbound socket guards.
- The admin egress page uses `@opencrane/isolation-network-egress/domains` to read saved domains alongside the gateway.
- Agent Gateway supplies the local network listener and uses [Egress relay](relay/README.md) for receipt recovery, and admission code in Models uses its relay registry to report each connection outcome once.

## Verification

Run typechecks for each package from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-addresses
nice -n 10 npm run typecheck -w @opencrane/isolation-network-https
nice -n 10 npm run typecheck -w @opencrane/isolation-network-egress
```

Run the egress socket tests from the repository root with local sockets available.

```sh
nice -n 10 npx vitest run tests/integration/models/egress/test/egress-guard.test.ts tests/integration/models/egress/test/egress-relay.test.ts
```

## Linked files

- [Network addresses](addresses/README.md) and [technical guide](addresses/README.robot.md)
- [Remote HTTPS requests](https/README.md) and [technical guide](https/README.robot.md)
- [Egress checks](egress/README.md) and [technical guide](egress/README.robot.md)
- [Egress relay](relay/README.md)
