# Routine access tests

[Routine access tests](README.md)

## Contract

- Seed and target ownership receipts are required. Other members and unsupported events are
  ignored.
- History reads have their own deadline, and unavailable history is refused without error
  details.
- These tests preserve existing rules and do not enable new scheduling. Legacy records remain
  unavailable.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/authz/routines
nice -n 10 npx vitest run tests/integration/authz/routines/test
```
