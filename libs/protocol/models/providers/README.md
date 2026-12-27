# Provider replies

## What this is

Name the provider actions and check the details, usage and refusal reasons shown in settings.
An administrator can see which assistants use a model. If a request fails,
the page can tell a missing price apart from a lack of permission.

## Where it fits

These [model contracts](../README.md) belong to [Protocol](../../README.md).
[Web](../../../../apps/web/state/models/providers/README.md) checks replies
from the [provider routes](../../../../apps/server/src/providers/README.md).
[Provider events](../../../events/models/providers/README.md) define the services
and model choices. [Receipts](../../record/receipts/README.md) define when
Server has recorded a change. The checks run in memory. They hold no credentials and make no network calls.

```mermaid
flowchart LR
  web["Web<br/>provider settings"] -.-> contracts["Provider settings<br/>actions and replies"]
  setup["Chat setup<br/>saved revisions"] -.-> contracts
  models["Models<br/>refusal reasons"] -.-> contracts
  contracts -.-> events["Provider events<br/>services and choices"]
  contracts -.-> receipts["Receipts<br/>saved changes"]
  contracts -.-> json["Protocol JSON<br/>additional fields"]
  contracts -.-> zod["Zod<br/>check values"]
```

## What it is responsible for

- Check connections, selected models, price tables and task routing.
- Distinguish an absent change from a recorded check that has no answer yet.
- Read a saved change receipt and its reported progress.
- Identify an assistant or silo choice and the number of assistants using it.
- Distinguish a refusal to choose a model from a refusal to test it.

## Processes it handles

**Review usage.** Web reads the models assigned to a connection. It can show
an assistant count without needing the saved position of the chat default.

**Recover from a refusal.** A missing price can prevent a paid test.
A model choice can fail because the connection is unavailable or the model
is disabled. The caller retains the HTTP refusal when the reason is unfamiliar.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/providers/test` at the root.
For example, read the reason for a refused test.

```ts
import { providerForbiddenSchema } from '@opencrane/protocol-models-providers/refusals';

const reply = providerForbiddenSchema.parse({ reason: 'unknown_price' });
```

## Where to read more

Read the [reply formats](README.robot.md), [source guide](src/README.md)
and [reply examples](test/README.md).
