# Log redaction

## What this is

Keep private addresses and sensitive field values out of service logs.
For example, an operator can see that a sign-in callback reached Server
without seeing the code in the address. A numeric count of tokens remains
useful for investigating costs. A field containing an access token must be hidden.

## Where it fits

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
