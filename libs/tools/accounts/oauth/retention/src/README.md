# Access retention modules

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [Retained OAuth access tokens](../README.md) › Access retention modules

Look first at the retained-access helper to see how live tokens are saved and matched by
generation before reading expiry retirement.

## Main files

- [oauth-access-expiry.ts](oauth-access-expiry.ts) — Verify saved generation expiry against
  account history and delete proven expired access-only copies
- [oauth-retained-access.ts](oauth-retained-access.ts) — Save and read an exact access-only
  copy bound to its saved generation and expiry

[Verification](../README.robot.md#verification)
