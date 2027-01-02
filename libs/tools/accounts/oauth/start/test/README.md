# Private sign-in failure handling

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [OAuth Sign-In Attempts and Callbacks](../README.md) › Private sign-in failure handling

These tests guard against leaking raw provider exceptions or response bodies into JSON or
copied handler replies when personal sign-in fails.

## Main files

- [oauth-failure.test.ts](oauth-failure.test.ts) — Verify failed sign-in results keep provider
  errors and rejected bodies private to Server handlers and out of JSON or copied replies

[Verification](../README.robot.md#verification)
