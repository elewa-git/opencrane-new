# Memory operation logs

## What this is

Time Memory operations and report safe refusal reasons without private text.
An operator can see which check failed and how long it took. Private facts,
credentials and the member’s identity stay out of the log.

## Where it fits

[Server](../../../apps/server/src/memory/README.md) and the [Memory packages](../README.md)
use the same refusal reasons. [Models](../../models/main/README.md) measures
the checks it runs before admitting a tool call. [Observability](../../observability/README.md)
writes the messages through the logger in the calling service.

```mermaid
flowchart LR
  server["apps/server<br/>requests"] -.-> logs["libs/memory/operations<br/>safe logs and timings"]
  memory["libs/memory/main<br/>access history"] -.-> logs
  models["libs/models<br/>tool admission"] -.-> logs
  logs -.-> events["libs/events/main<br/>Memory context refusal"]
  logs -.-> tools["libs/memory/tools<br/>refusal codes"]
  logs -.-> logger["libs/observability<br/>structured logger"]
```

## What it is responsible for

- Report a known reason when a check fails. Keep private error messages out of logs.
- Measure preparation, delivery and writes using time in milliseconds.
- Return the original result or propagate the original failure to the caller.

## Processes it handles

1. **A private read fails.** The logger recognises a known reason in the error
   or its causes. It records a fixed fallback when no safe reason is available.
2. **A turn starts.** Models times each grant and history check. The log
   identifies the kind of check without revealing which stream it read.

## How to run or test it

From the repository root, check the package and run the refusal tests.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-operations
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/requests/initial-memory-refusal.test.ts
```

Wrap the operation in a named function. The caller receives the saved result.

```ts
import { MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import { measureMemoryOperation } from '@opencrane/memory-operations/operations';

function saveFact(save: () => Promise<void>)
{
  return measureMemoryOperation(MemoryOperation.SaveFact, save);
}
```

## Where to read more

- [Source guide](src/README.md) lists the two loggers and the refusal codes.
- [Implementation guide](README.robot.md) lists the fields and limits.
- [Server](../../../apps/server/src/memory/README.robot.md) describes each measured stage.
