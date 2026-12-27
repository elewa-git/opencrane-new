# Budget stop tests

[Budget stop tests](README.md)

## Contract

- The stop handler reads conversations from the content database and requires a source event in
  saved budget history
- One exhaustion event records every binding reason, and replay still accepts older events that
  name only a scope

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/models/stopping
nice -n 10 npx vitest run tests/integration/models/stopping/test
```
