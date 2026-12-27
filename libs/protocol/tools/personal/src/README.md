# Personal connection source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Personal tool connections protocol](../README.md) › Personal connection source

This folder holds the contracts that My tools and Server share when a member manages a tool account.

## Main files

- [personal-connections.ts](personal-connections.ts) contains the schemas, shared values and their main types. It is the package's `.` export.
- [personal-connections.types.ts](personal-connections.types.ts) contains types for a profile detail, a profile row and a connection need. It is the `/types` export.

## How the source is grouped

The main file follows the member's tasks.

- View tools, profiles and connection settings
- Submit a key or select an account
- Give provider consent and return to a chat
- Choose which assistants may use a key
- Revoke a connection and recover its result

## Boundaries

A valid message has the right shape. Server must still decide whether the member may make the change. Callers also compare change references with the original request and compare saved expiry times with the current time.

Pending key records omit key material. When the schema reads an object with extra fields, its parsed output leaves those fields out. Save that parsed output.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-personal
```

The [test guide](../test/README.md) lists the behaviour covered by tests.

## Related guides

- [Package overview](../README.md)
- [Technical guide](../README.robot.md)
