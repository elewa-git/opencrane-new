# Pass signing and verification tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Signed passes for Computers and services](../README.md) › Pass signing and verification tests

These tests address the risk that an altered, expired or misdirected pass is accepted for the
wrong request.

## Main files

- [provider-turn-validation.test.ts](provider-turn-validation.test.ts) — Check that malformed
  provider choices are refused before signing
- [scanner-tokens.test.ts](scanner-tokens.test.ts) — Check scanner identity, purpose, signature
  and expiry
- [tokens.test.ts](tokens.test.ts) — Check pass lifetimes, command binding and separation
  between uses

[Verification](../README.robot.md#verification)
