# Provider check receipts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Provider check receipts

**Connecting a model provider**

Ask to test a connection → **Match the receipt to the request** → Show the result in settings

## What this is

An administrator testing a provider needs to know that the right connection answered. A
saved request alone cannot confirm that. This package compares the private gateway receipt
with the provider and revision named in the signed request.

## Where it fits

Server calls this package after a signed check and uses the result to update what the
provider settings page can show.

These [model contracts](../README.md) protect the provider settings page.
[Server](../../../../apps/server/src/providers/README.md) calls this package
after a signed check. It reads the reply in memory. It cannot contact a provider,
read keys or reserve money. The [verification agent](../../../agents/verification/README.md)
owns the request sent to the model.

```mermaid
flowchart LR
  server["Server"] -.-> checks["Provider check receipts"]
  checks -.-> requests["Verification commands"]
  checks -.-> settings["Provider replies"]
  checks -.-> events["Provider events"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the receipt match the request?"} -->|Yes| yesPath["Pass the receipt to settings"]
  decision -->|No| noPath["Leave the result unconfirmed"]
```

- The provider, saved revision and operation must all match the signed request.
- An incomplete reply, or one for another connection, leaves the result unconfirmed, and the
  administrator can look up the command.
- A refused check is reported separately from a saved request.
- Private fields stay out of settings.
- This package only reads the reply, so contacting providers, reading keys and reserving
  money happen elsewhere.

## What it is responsible for

- Match the provider ID, saved revision and operation.
- Keep private fields out of settings.
- Distinguish a refused check from a saved request.

## Processes it handles

An administrator asks to test a connection. Server sends the command to
Agent Gateway. The [reply check](src/verification.ts) reads the saved position
and change ID. If another connection was checked or the reply is incomplete,
Server cannot confirm the result. The administrator can look up the command.

## How to run or test it

Run the in-memory examples from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-provider-checks
nice -n 10 npx vitest run libs/protocol/models/provider-checks/test
```

Check the reply against the provider and revision from the signed request.

```ts
import { verificationReply } from '@opencrane/protocol-models-provider-checks';

async function confirmProvider(reply: Response)
{
  return verificationReply(reply, 'primary', 7);
}
```

## Where to read more

Read the [private contract](README.robot.md), [source guide](src/README.md)
and [examples](test/README.md). [Provider replies](../providers/README.md)
define the fields shared with Web. [Verification](../verification/README.md)
defines the signed command and refusal status.
