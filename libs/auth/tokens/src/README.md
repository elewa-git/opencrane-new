# Pass signing and verification

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Signed passes for Computers and services](../README.md) › Pass signing and verification

Start with the main token module, because it defines the audiences and purposes that separate
one kind of pass from another.

## Main files

- [command-capability.ts](command-capability.ts) — Match a signed pass to its original command,
  audience and installation
- [tokens.ts](tokens.ts) — Sign and verify passes for Computers, turns and service requests

[Verification](../README.robot.md#verification)
