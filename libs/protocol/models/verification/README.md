# Paid model test request

## What this is

Define the single paid request an administrator can authorise to test a model.
The administrator chooses a model. The test always asks it to reply with OK.

## Where it fits

The [verification agent](../../../agents/verification/README.md) builds the request.
[Provider admission](../../../models/main/src/admission/providers/README.md)
uses the same definition to reject an altered prompt or token limit.
This [Protocol](../../README.md) package runs in memory and holds no credentials.

```mermaid
flowchart LR
  web["Web provider settings"] -.->|choose check| contract
  server["Provider settings API"] -.->|validate command| contract
  contract -.-> fields["Event identifiers and model names"]
  agent["Verification agent"] -.->|build request| contract["Paid model test"]
  admission["Provider admission"] -.->|check request and reply| contract
  agent -->|signed attempt| gateway["Agent Gateway"]
  gateway -->|check before sending| admission
```

## What it is responsible for

Describe the [administrator’s choice](src/command.types.ts) of a connection check,
a paid test or no test. Name the agent on a reservation, limit the time it waits and fix the request fields.
Check [the reply](src/reply.ts) before using model names or reported token counts.
The caller checks consent, current permissions and the spending limit.

## Processes it handles

The agent sends a single request through Agent Gateway. Provider admission checks
that the selected model matches the signed command. It compares the submitted
body with this request before releasing credentials for the call.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/verification/test libs/agents/verification/test`
at the repository root. The [examples](test/README.md) need no provider account.
To inspect the request without sending it, supply a model name.

```ts
import { testBody } from '@opencrane/protocol-models-verification';

const request = testBody('example-model');
```

## Where to read more

See the [request fields](README.robot.md) and the [source guide](src/README.md).
