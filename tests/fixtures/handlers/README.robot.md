# Handler test fixtures

[Handler test fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/handlers-fixture` | [test/helpers.ts](test/helpers.ts) |
| `@opencrane/handlers-fixture/sessions` | [test/session-diagnostics.ts](test/session-diagnostics.ts) |
| `@opencrane/handlers-fixture/upgrade` | [test/upgrade-fixture-handlers.ts](test/upgrade-fixture-handlers.ts) |

## Contract

- `clockDatabase` applies the pg-boss test clock on the same connection as each queue
  statement. It returns that connection to the shared pool on failure.
- Crash barriers surround the SQL commit in a real process, with NATS and pg-boss still in use.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/handlers
```
