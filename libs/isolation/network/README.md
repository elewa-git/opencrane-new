# Network checks

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Network checks

Approve a destination -> **Check addresses, HTTPS, and egress** -> Transfer data

## Purpose

Outbound requests and socket relays risk reaching internal networks or an unapproved host if a URL, DNS answer, or TLS handshake goes unchecked. This folder groups the three network isolation packages that validate HTTPS endpoints, public IP ranges, pinned HTTPS requests, and silo egress sockets.

## Main packages

- [Network addresses](addresses/README.md) (`@opencrane/isolation-network-addresses`) validates direct HTTPS endpoints and public IPv4 and IPv6 addresses.
- [Remote HTTPS requests](https/README.md) (`@opencrane/isolation-network-https`) resolves and pins a verified public address, verifies the original hostname certificate, and limits a single HTTPS POST exchange.
- [Egress checks](egress/README.md) (`@opencrane/isolation-network-egress`) reads saved silo domain lists, checks the first TLS ClientHello hostname, verifies all resolved addresses, and opens a socket to the first checked public IP.

## Boundaries

These packages check the supplied address and the start of the encrypted connection. Callers own permission decisions, domain storage writes, and the lifetime of the connection after setup.

## Callers

- Registration, OAuth, and server tool setup use `@opencrane/isolation-network-addresses` to check endpoints and resolved addresses.
- Tool accounts and catalogue discovery use `@opencrane/isolation-network-https` for sign-in and tool descriptions.
- Models and the gateway use `@opencrane/isolation-network-egress` for domain allowlist lookups and outbound socket guards.
- The admin egress page uses `@opencrane/isolation-network-egress/domains` to read saved domains alongside the gateway.

## Verification

Run typechecks for each package from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-addresses
nice -n 10 npm run typecheck -w @opencrane/isolation-network-https
nice -n 10 npm run typecheck -w @opencrane/isolation-network-egress
```

Run the egress socket tests from the repository root with local sockets available.

```sh
nice -n 10 npx vitest run libs/models/main/test/egress-guard.test.ts libs/models/main/test/egress-relay.test.ts
```

## Linked files

- [Network addresses](addresses/README.md) and [technical guide](addresses/README.robot.md)
- [Remote HTTPS requests](https/README.md) and [technical guide](https/README.robot.md)
- [Egress checks](egress/README.md) and [technical guide](egress/README.robot.md)
