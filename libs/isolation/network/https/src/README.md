# Remote HTTPS source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Isolation](../../../README.md) › [Network checks](../../README.md) › [Remote HTTPS requests](../README.md) › Remote HTTPS source

## Purpose

Contains the pinned HTTPS client and its network, deadline, request, and response type contracts for `@opencrane/isolation-network-https`.

## Main files

- [remote-https.ts](remote-https.ts) exports `prepareRemote` and `exchangeRemote` for address pinning, certificate hostname verification, handshake deadline enforcement, and single POST exchange handling.
- [remote-https.types.ts](remote-https.types.ts) exports `RemoteSendDeadline`, `RemoteNetwork`, `RemoteReply`, `RemotePost`, and `RemoteResponseChecks`.

## Boundaries

Handles resolution pinning and one HTTPS POST exchange with bounded response checks. Leaves permission policy, refusal definitions (`RemoteRefusal` in `@opencrane/events-egress`), and session management to callers.

## Caller

Imported via `@opencrane/isolation-network-https` and `@opencrane/isolation-network-https/types` by tool accounts and catalogue discovery.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-network-https
```

## Related guides

- [Remote HTTPS requests](../README.md)
- [Technical guide](../README.robot.md)
