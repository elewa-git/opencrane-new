# Session tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Browser sessions](../README.md) › Session tests

These tests address the risk of accepting a session that was altered, has expired or was issued
under different identity settings.

## Main files

- [session-cookie.test.ts](session-cookie.test.ts) — Check signed-in request headers and
  overrides
- [session.test.ts](session.test.ts) — Check valid, altered and expired sessions

[Verification](../README.robot.md#verification)
