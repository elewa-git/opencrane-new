# Memory restore checks

[Memory restore checks](README.md)

## Contract

- The replay case uses encrypted synthetic facts, forgets a root and its historical dependant,
  then replays the older events twice. The forgotten facts must stay unsearchable, another
  scope must stay readable and the deletion markers must remain unchanged.
- The guard intercepts attempted appends, jobs, workload access, token issuance and `fetch`,
  and counts forbidden effects, which the test expects to be zero. It also injects changed
  custody or source evidence, so that a matching wrong key is refused after authentication and
  truncated current source history is refused before the database is opened.
- The suite needs real NATS and a disposable PostgreSQL database supplied through
  `PG_TEST_URL`.
- The test loads the guard from the separate `test/guard.mjs` file.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/memory/restore
nice -n 10 npx vitest run tests/integration/memory/restore/test
```
