# Provider replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Provider replies

**Managing model providers**

Change a provider setting → **Check the reply and receipt** → Show progress or the refusal

## What this is

An administrator changing a provider needs to know what was saved and which models are
enabled. When something fails, the reason should point to the actual problem, such as a
missing price or a lack of permission. This package checks those settings, receipts and
refusal reasons.

## Where it fits

Web checks replies from the provider routes here, then uses them to show settings, progress
and failures to the administrator.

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
  contracts -.-> zod["Zod<br/>check values"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the refusal reason recognised?"} -->|Yes| yesPath["Show the specific reason"]
  decision -->|No| noPath["Keep the HTTP refusal"]
```

- A saved change has a receipt that shows its reported progress.
- A change that cannot be found is kept separate from a recorded check still awaiting an
  answer.
- When a reason is unfamiliar, the caller keeps the original HTTP refusal.

## What it is responsible for

- Check connections, selected models, price tables and task routing.
- Distinguish an absent change from a recorded check that has no answer yet.
- Read a saved change receipt and its reported progress.
- Distinguish a refusal to choose a model from a refusal to test it.

## Processes it handles

**Review a change.** Web checks the receipt and the latest verification
result. [Model usage](../usage/README.md) checks which assistants rely on the model.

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
