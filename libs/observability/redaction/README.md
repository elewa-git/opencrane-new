# Log redaction

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Observability](../README.md) › Log redaction

**Keeping private data out of logs**

Receive an address or field → **Hide its sensitive parts** → Return the filtered value

## What this is

Service logs need enough detail to investigate a problem without exposing someone's
credentials. An operator can see that a sign-in callback arrived, for example, while the
code in its address stays hidden. This library holds the shared rules for what to remove.

## Where it fits

Server filters request addresses with these rules, the shared logger applies them to
finished records, and handler recording uses the same marker for failures it cannot safely
show in a trace.

[Server](../../../apps/server/src/runtime/README.md) removes private parts of
a request address before logging it. The [shared logger](../main/README.md)
applies the same rule to text in a finished record and checks field names
at each level. [Handler recording](../handlers/README.md) uses the shared
marker for failures it cannot represent safely in a trace.

This [Observability](../README.md) package runs inside each caller. It has
no runtime dependencies and writes no logs itself.

```mermaid
flowchart LR
  server["Server<br/>Request logging"] -.-> rules["Observability<br/>Redaction rules"]
  logger["Shared logger"] -.-> rules
  handlers["Handler attempts"] -.-> rules
  server -.-> logger
  handlers -.-> logger
  logger -->|writes checked records| stream["Process output"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is this field name treated as sensitive?"} -->|Yes| yesPath["Replace its value with the shared marker"]
  decision -->|No| noPath["Keep the value, subject to address checks"]
```

- Everything from the first query or fragment marker in an address is removed.
- Private identifiers in history and member change paths are masked.
- Access tokens are hidden, while numeric token counts stay visible for investigating costs.
- The rules cover specific field names and paths and cannot find every secret in free text,
  so callers must keep private content out of messages.

## What it is responsible for

- Remove text from the first query or fragment marker in an address.
- Mask private identifiers in history and member change paths.
- Recognise sensitive fields, credential references and token counts.
- Define the shared marker that tells the reader a value was hidden.

## Processes it handles

A person returns from signing in. Server keeps the callback path and removes
the query before logging the request. If an operation fails, the service
logger checks nested fields as well. It can keep an ordinary request id and
hide an authorisation header in the same record.

Always keep private content out of log messages. The rules cover specific
field names and paths. They cannot find every secret in arbitrary text.

## How to run or test it

The returned path in this example is `/callback`.

```ts
import { redactUrl } from '@opencrane/observability-redaction';

const path = redactUrl('/callback?code=example');
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/observability-redaction
nice -n 10 npx vitest run --maxWorkers=1 libs/observability/redaction/test
```

## Where to read more

- [Exact matching rules](README.robot.md)
- [Header and path checks](src/README.md) and [wire examples](test/README.md)
- [How the logger checks the final record](../main/README.robot.md)
