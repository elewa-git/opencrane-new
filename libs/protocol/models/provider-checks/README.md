# Provider check receipts

## What this is

Confirm the provider and revision named in a private gateway receipt.
A saved request alone cannot confirm that the provider answered.

## Where it fits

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
