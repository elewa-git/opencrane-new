# Memory cleanup

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Memory cleanup

**Forgetting or correcting a fact**

Member corrects or forgets a fact → **Remove old keys and check search** → Record completion if removal is confirmed

## What this is

When a member forgets a fact, it disappears from view at once, but its old key and search
text must also go. This package removes the old keys and checks that the old content no
longer appears in the search tables. Only then can the receipt confirm that the key and
search text are gone.

## Where it fits

[Memory changes](../changes/README.md) records the correction or deletion.
[Ops](../../../apps/ops/README.md) runs this package in the dispatcher when
it receives that event. The dispatcher supplies each connection and the
key directory. This package runs no service of its own.

```mermaid
flowchart LR
  ops["apps/ops<br/>dispatcher"] -.-> cleanup["libs/memory/cleanup<br/>retire old revisions"]
  cleanup -.-> handlers["libs/handlers<br/>queue and recovery"]
  cleanup -.-> projections["libs/projections<br/>revision and key checks"]
  cleanup -.-> store["libs/event-store<br/>scope history and completion"]
  cleanup -->|verifies search results| db["PostgreSQL<br/>Memory read tables"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is removal confirmed?"} -->|Yes| yesPath["Record completion"]
  decision -->|No| noPath["Report it as unconfirmed"]
```

- A queued job must match its saved event before any revision key is removed.
- After a correction, earlier revisions lose their keys and the replacement stays.
- Completion is recorded only when the read tables have caught up and the old content is
  absent from them.
- When the dispatcher restarts, recovery finds missing jobs and retries failed ones. If
  completion was already saved, it finishes the job without repeating the deletion.

## What it is responsible for

- Match a queued change to its saved event before removing revision keys.
- Check that the read tables have caught up and the old content is absent.
- Record completion or report that the worker could not confirm it.
- Recover missing jobs and retry retained failures when the dispatcher restarts.

## Processes it handles

1. **A member corrects a fact.** Follow the earlier revisions, remove
   their keys and keep the replacement. Check the search tables before
   reporting completion.
2. **The dispatcher stops after saving the result.** Recovery finds the
   saved completion and finishes the job without repeating the deletion.

## How to run or test it

Run these commands from the repository root with the
[Ops test services](../../../apps/ops/README.md#how-to-run-or-test-it).

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-cleanup
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/memory/{memory-cleanup,memory-correction,worker-memory-cleanup}.test.ts
```

The dispatcher calls recovery after it has read the checkpoint and before
it starts the workers.

```ts
import { recoverMemoryCleanup } from '@opencrane/memory-cleanup/cleanup-recovery';
import type { HandlerRuntime } from '@opencrane/handlers-queue';
import type { EventSource } from '@opencrane/projections/models/event-source';

export function restoreJobs(runtime: HandlerRuntime, source: EventSource, checkpoint: number)
{
  return recoverMemoryCleanup(runtime, source, checkpoint);
}
```

## Where to read more

- [Memory](../README.md) shows how access, writes and cleanup fit together.
- [Source guide](src/README.md) lists the handler and integration cases.
- [Implementation guide](README.robot.md) describes the recovery rules.
