# In-memory logs for tests

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › In-memory logs for tests

**Testing that logs protect private details**

Trigger a failed request → **Capture the complete log** → Search for exposed credentials

## What this is

When a request fails, the error may contain a password or access key. This fixture keeps the
log text sent to it in memory, so a test can check that such details stayed out. The test
can also check that an operator would still have enough information to find the fault.

## Where it fits

Server, Ops and Observability tests give this destination to the real service logger, then
inspect the text and fields that arrive.

[Server](../../../apps/server/README.md), [Ops](../../../apps/ops/README.md)
and [Observability](../../../libs/observability/README.md) tests provide
this destination to the service logger. The logger still checks each line
before writing it. The fixture records exactly what arrives.

```mermaid
flowchart LR
  tests["Server, Ops and<br/>Observability tests"] -.-> capture["Log fixture"]
  tests -.-> logger["Service logger"]
  logger -->|writes log text| capture
  capture -.-> parser["Zod<br/>JSON object check"]
  capture -.-> fields["Redaction<br/>log field types"]
```

### Business logic

- Text is kept exactly as written and in its original order, so a leak remains visible to
  the test.
- A record split across several writes is still read as one complete record.
- Broken JSON and values that are not objects are rejected.
- Each test owns its own destination, which gives no access to service logs elsewhere.

<details>
<summary>Technical details</summary>

Collect service logs in memory so tests can check what a service wrote.
A failed request can carry credentials inside an error. A test can inspect
the complete output and confirm that none of those values reached the log.

</details>

## What it is responsible for

- Keep all text in the order it was written.
- Read complete records even when a write ends part way through a line.
- Reject broken JSON and values that are not objects.

The test owns its destination. It needs no running service, log file or
collector. The fixture grants no access to service logs outside that test.

## Processes it handles

Pass a new destination to the logger before triggering the failure. Inspect
the complete text for sensitive values. Then check individual fields to
confirm the operator still receives enough information to find the fault.

## How to run or test it

A test can send the real logger to memory.

```ts
import { memorySink } from '@opencrane/logging-fixture';
import { createLogger } from '@opencrane/observability';

const capture = memorySink();
const settings = { destination: capture.stream, level: 'info' };
const logger = createLogger('example', settings);
logger.info('Request started');
const records = capture.lines();
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/logging-fixture
nice -n 10 npx vitest run --maxWorkers=1 tests/fixtures/logging/test
```

## Where to read more

- [Exact input and output](README.robot.md)
- [Implementation](src/README.md) and [examples](test/README.md)
- [Other shared test fixtures](../README.md)
