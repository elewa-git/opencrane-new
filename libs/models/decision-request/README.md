# Private decision requests

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Private decision requests

**Checking a private service request**

Receive the signed command → **Check its size and text** → Keep the original for verification

## What this is

Private services send each other signed commands, such as a change to a spending limit. If
the text is altered or can be read in two ways, the receiver cannot trust what was signed.
This step checks that a command is readable and keeps its original wording for the signature
check.

## Where it fits

Approver, Agent Gateway and the provider routes pass incoming requests here, then use the
original text to check the signature.

The [Approver](../../../apps/approver/README.md) owns the private listener.
Its [request handler](../decisions/handler/src/decision.ts) and other [Models](../README.md)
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

### Business logic

```mermaid
flowchart TD
  decision{"Is the command readable and within the size limit?"} -->|Yes| yesPath["Pass on the original text"]
  decision -->|No| noPath["Reject the request"]
```

- A command that is too large, badly encoded or ambiguous is rejected before a route can use
  its contents.
- Field order and extra fields are kept because changing either could alter what was signed.
- A matching signature is only part of the check, and the command still needs the right
  fields and a caller with permission.
- Spending changes forwarded by Agent Gateway are refused if they begin with a byte order
  mark, so the receiver sees exactly what was checked.
- The connection is checked again before money is held, and a caller who has disconnected
  gets no reservation.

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
The [admission guide](../decisions/README.md) explains who checks
the requested operation.
