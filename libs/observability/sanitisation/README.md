# Safe service log output

## What this is

Check rejected values and remove sensitive details before a service writes a log line.
An operator needs to see which database operation failed. The message from
the database can also contain a person’s text. The log keeps the error code
and replaces those details with a fixed message.

## Where it fits

Services and [event handlers](../handlers/README.md) check a cause before
they pass it to the [service logger](../main/README.md). After the logger
turns its fields into a line of JSON, it sends that line here for a final
check. The [redaction rules](../redaction/README.md) identify sensitive
names and private parts of web addresses.

```mermaid
flowchart LR
  callers["Services and handlers"] -.-> checks["Cause checks"]
  callers -->|report a failure| logger["Service logger"]
  logger -->|check finished line| clean["Log sanitisation"]
  checks -.-> fields["Zod<br/>value checks"]
  clean -.-> fields
  clean -.-> rules["Redaction rules"]
  logger -->|write checked line| output["Log destination"]
```

## What it is responsible for

- Preserve error details needed by the logger when a request fails.
- Clean nested fields, URLs and database errors in the final text.
- Limit how deeply the logger follows objects, even when they contain a cycle.
- Replace malformed lines before any part of their contents reaches the log.

A checked cause can still contain secrets. Send it only to the shared
logger. Never use it as a reply to the person making the request.

## Processes it handles

An event handler catches a failed request and reports the cause. The logger
adds the active request details and serialises the error. The final check
can now find private fields inside the outcome, including fields a child
logger supplied earlier. If it cannot read the complete record, it emits
only a fixed error line.

## How to run or test it

This example removes the query from a callback address.

```ts
import { sanitizeLogFields } from '@opencrane/observability-sanitisation';

const details = { url: '/callback?code=example' };
const safe = sanitizeLogFields(details);
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/observability-sanitisation
nice -n 10 npx vitest run --maxWorkers=1 libs/observability/sanitisation/test
```

## Where to read more

- [Contracts and failure behaviour](README.robot.md)
- [Implementation](src/README.md) and [examples](test/README.md)
- [How services use these logs](../README.md)
