# Network addresses source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Isolation](../../../README.md) › [Network checks](../../README.md) › [Network addresses](../README.md) › Network addresses source

## Purpose

Contains the pure URL and IP address policy logic exported by `@opencrane/isolation-network-addresses`.

## Main files

- [address-policy.ts](address-policy.ts) implements and exports `remoteEndpoint` for direct HTTPS URL parsing and `isPublicAddress` for public IPv4 and IPv6 range checks.

## Boundaries

Performs synchronous address validation with zero DNS lookups, socket calls, or permission state.

## Caller

Imported through the package root export `@opencrane/isolation-network-addresses` by registration, OAuth, server tool setup, `@opencrane/isolation-network-https`, and `@opencrane/isolation-network-egress`.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-addresses
```

## Related guides

- [Network addresses](../README.md)
- [Technical guide](../README.robot.md)
