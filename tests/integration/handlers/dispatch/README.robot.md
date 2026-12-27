# Handler dispatch tests

[Handler dispatch tests](README.md)

## Contract

- A dry run or a missing stop confirmation must change nothing. Unfinished jobs block an
  upgrade in both modes, while failed jobs are reported and allow it to proceed.
- Readiness must be withdrawn while a failed dispatch waits for the database to unlock.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/handlers/dispatch
nice -n 10 npx vitest run tests/integration/handlers/dispatch/test
```
