# Paid model test request

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Paid model test request

**Testing a model before use**

Choose a model to test → **Agree the paid request** → Check the model's reply

## What this is

An administrator who has connected a model provider may want proof that a model answers. A
real test costs money, so the request is fixed in advance. It always asks the chosen model
to reply with OK.

## Where it fits

The verification agent builds its request from this definition, and provider admission uses
the same definition to check that request before releasing credentials.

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

### Business logic

- The administrator can choose a connection check, a paid test or no test.
- Each authorised paid test sends a single request with fixed fields and a limited waiting
  time.
- Admission refuses a request if the prompt or token limit has been altered, or if the model
  differs from the signed command.
- Model names and reported token counts are used only after the reply has been checked.
- The calling service remains responsible for checking consent, current permissions and the
  spending limit.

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
