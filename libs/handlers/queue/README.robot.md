# Handler job queue

[Handler job queue](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/handlers-queue/testing/attempt` | [src/attempt.ts](src/attempt.ts) |
| `@opencrane/handlers-queue/testing/job-key` | [src/job-key.ts](src/job-key.ts) |
| `@opencrane/handlers-queue` | [src/queue.ts](src/queue.ts) |

## Contract

- `HandlerRuntime` runs pg-boss statements on the same connection as the saved event, using a
  dedicated schema in the supplied silo database.
- `withinAttempt` limits database operations to one attempt and rolls back on abort even if the
  handler ignores cancellation.
- `handlerWorkerConcurrency` reserves one slot per handler so that database connections remain
  for Server and other workers.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/handlers/queue
```
