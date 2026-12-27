# Personal account selection tests

[Personal account selection tests](README.md)

## Contract

- After a refresh the choice remains, but eligibility uses only the current generation and
  expiry
- Replay and eligibility checks must not trigger refresh, custody or upstream calls
- Recovering a lost receipt must not restore a cleared choice or accept another account
- The catalogue renewal case covers 3000 checks and expects only new events to be used

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/account-selection
nice -n 10 npx vitest run tests/integration/models/account-selection/test
```
