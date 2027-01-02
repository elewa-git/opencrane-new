# Company account choices

[Company account choices](README.md)

## Contract

- Selection is recorded with one conditional append, so concurrent choices must resolve against
  the same history.
- The saved profile check covers account verification, expiry and exact custody without
  upstream calls.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/accounts
nice -n 10 npx vitest run tests/integration/models/accounts/test
```
