# Private decision requests

## What this is

Check private decision requests before a route can use their contents.
A signed command must arrive as readable JSON with no ambiguous keys.
Keep the caller's original text so the receiving route can verify it.

## Where it fits

The [Approver](../../../apps/approver/README.md) owns the private listener.
Its [request handler](../main/src/decision.ts) and other [Models](../README.md)
routes use this library on incoming requests. It reads the existing connection.
It opens no ports, stores no credentials and writes no events.

```mermaid
flowchart LR
  handler["Models<br/>private request handler"] -.-> reader["Decision request<br/>body and connection"]
  providers["Provider routes<br/>signed changes"] -.-> reader
  gateway["Agent Gateway<br/>signed budget changes"] -.-> reader
  reader -.-> events["Events<br/>JSON checks"]
  reader -.-> values["Zod<br/>original signed value"]
  reader -.-> http["Node HTTP<br/>incoming request"]
```

## What it is responsible for

- Limit the number of bytes accepted before reading the text.
- Reject invalid encoding or ambiguous JSON.
- Keep the original text and [parsed fields](src/signed-value.validator.ts) for signature checks.
- Reject a disconnected client before a route reserves money.

## Processes it handles

A caller sends a signed request in several pieces. The reader checks the
combined size before decoding the text, so a character can cross two pieces.
The route checks the signature before it interprets any field. Reordering
fields, or dropping an extra field, could change what was signed. A match
still requires the right command fields and the caller's permission.

When Agent Gateway forwards a spending change, it uses the original bytes.
It rejects a leading byte order mark so the receiver sees exactly what
the Gateway checked.

A caller can disconnect during those checks. The handler checks the connection
again before asking the budget writer to hold any money.

## How to run or test it

Run from the repository root with the workspace dependencies installed.

```sh
nice -n 10 npm run typecheck -w @opencrane/models-decision-request
nice -n 10 npx vitest run libs/models/decision-request/test
```

Read the original request text for a route that requires a body.

```ts
import type { IncomingMessage } from 'node:http';
import { readBody } from '@opencrane/models-decision-request';

async function signedText(request: IncomingMessage)
{
  return readBody(request);
}
```

## Where to read more

Read the [byte and connection requirements](README.robot.md),
[implementation guide](src/README.md) and [request examples](test/README.md).
The [admission guide](../main/src/admission/README.md) explains who checks
the requested operation.
