# Tool publication and call timing checks

[Tool publication and call timing checks](README.md)

## Contract

- Review deadlines stay in milliseconds, and a missing or invalid date remains distinct from an
  unbounded deadline.
- The deadline check keeps certificate validation intact and advances one clock just before the
  send.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/mcp
nice -n 10 npx vitest run tests/integration/models/mcp/test
```
