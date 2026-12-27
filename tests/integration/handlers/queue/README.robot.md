# Handler queue tests

[Handler queue tests](README.md)

## Contract

- The runtime suite uses PostgreSQL 17 and NATS. It covers recovery from a projection `SIGKILL`
  between delivery and SQL commit.
- Gateway lock acquisition must stay bounded even when every pooled connection is occupied. The
  caller lock timeout is reset before the connection is reused.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/handlers/queue
nice -n 10 npx vitest run tests/integration/handlers/queue/test
```
