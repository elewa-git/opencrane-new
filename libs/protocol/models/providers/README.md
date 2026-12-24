# Provider replies

## What this is

Check the provider details, model usage and refusal reasons shown in settings.
An administrator can see which assistants use a model. If a request fails,
the page can tell a missing price apart from a lack of permission.

## Where it fits

These [model contracts](../README.md) belong to [Protocol](../../README.md).
[Web](../../../../apps/web/state/models/providers/README.md) checks replies
from the [provider routes](../../../../apps/server/src/providers/README.md).
The checks run in memory. They hold no credentials and make no network calls.

```mermaid
flowchart LR
  web["Web<br/>provider settings"] -.-> contracts["Provider replies<br/>check returned fields"]
  setup["Chat setup<br/>saved revisions"] -.-> contracts
  models["Models<br/>refusal reasons"] -.-> contracts
  contracts -.-> json["Protocol JSON<br/>additional fields"]
  contracts -.-> zod["Zod<br/>check values"]
```

## What it is responsible for

- Check connections, selected models, price tables and task routing.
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
and [refusal examples](test/README.md).
