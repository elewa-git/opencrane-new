# Authorisation test fixtures

[Authorisation test fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/authz-fixture/routines` | [test/routine-fixture.ts](test/routine-fixture.ts) |
| `@opencrane/authz-fixture` | [test/services.ts](test/services.ts) |

## Contract

- The main entry exports `permissionStore`, `openfga`, `databases` and `until`. The routines
  entry exports `routine`, `joinedMember` and `history`.
- The container reaches loopback-only control databases through a bound relay. `pool.end()` can
  resolve before PostgreSQL has observed the final disconnect.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/authz
nice -n 10 npx vitest run tests/fixtures/authz/test
```
