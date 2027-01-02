# Concurrent personal tool checks

[Concurrent personal tool checks](README.md)

## Contract

- `delayReceiptReplies` slows receipt replies so that timing overlaps can be examined.
- A request that cannot confirm its receipt may not reuse one from an earlier request.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/personal-mcp
nice -n 10 npx vitest run tests/integration/models/personal-mcp/test
```
