# Egress source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Isolation](../../../README.md) › [Network checks](../../README.md) › [Egress checks](../README.md) › Egress source

## Purpose

Contains the silo domain reader, egress socket guard, and internal TLS ClientHello checker for `@opencrane/isolation-network-egress`.

## Main files

- [egress-domains.ts](egress-domains.ts) exports `readEgressDomains` through `@opencrane/isolation-network-egress/domains` to load one silo's saved domain list from `EventStore`.
- [egress-guard.ts](egress-guard.ts) exports `EgressTransport`, `systemTransport`, and `connectEgressDestination` through `@opencrane/isolation-network-egress/guard`.
- [egress-client-hello.ts](egress-client-hello.ts) is an internal module used by [egress-guard.ts](egress-guard.ts) to validate the opening TLS ClientHello hostname and buffer initial bytes via `readEgressHello`.

## Boundaries

Reads saved domain policy and guards socket setup up to a verified numeric IP connection. Leaves saving domain policies, approval decisions, and ongoing socket relay lifetime to callers.

## Caller

Imported via `@opencrane/isolation-network-egress/domains` by Models, the gateway, and the admin egress page, and via `@opencrane/isolation-network-egress/guard` by Models and the gateway.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-egress
```

```sh
nice -n 10 npx vitest run tests/integration/models/egress/test/egress-guard.test.ts tests/integration/models/egress/test/egress-relay.test.ts
```

## Related guides

- [Egress checks](../README.md)
- [Technical guide](../README.robot.md)
