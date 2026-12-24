# Default model for chat

## What this is

Check the saved chat default before switching on managed model calls.
An administrator can select a provider while another person changes its settings.
The command identifies the exact revision and pause the administrator reviewed.

## Where it fits

These [model contracts](../README.md) run in [Web](../../../../apps/web/state/models/providers/README.md),
[Server](../../../../apps/server/src/providers/README.md) and the development
and package setup clients. [Models](../../../models/main/src/admission/providers/README.md)
decides if calls can begin. The checks here run in memory and cannot enable a call.

```mermaid
flowchart LR
  web["Web<br/>chat settings"] -.-> setup["Chat default<br/>review saved settings"]
  server["Server<br/>check command"] -.-> setup
  installer["Setup clients<br/>choose a default"] -.-> setup
  models["Models<br/>enable calls"] -.-> setup
  setup -.-> records["Provider events<br/>choices and revisions"]
  setup -.-> receipts["Provider replies<br/>saved changes"]
  setup -.-> fields["Event fields<br/>command ID"]
```

## What it is responsible for

- Recognise a connection that has no default yet.
- Read the revision and event positions that belong to one saved change.
- Reject a switch-on command with missing, extra or invalid fields.

## Processes it handles

**Choose a first default.** [Direct setup](../../../../infra/dev-stack/provider-setup.ts)
waits for a saved default. A missing row may mean the worker has yet to record it.

**Enable managed calls.** Web sends the provider revision, provider position
and the position of the last pause. Server checks the command before Models
compares those values with the current records.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/chat-default/test` at the root.
For example, check a command for a new connection.

```ts
import { providerSwitchOnCommandSchema } from '@opencrane/protocol-models-chat-default';

const command = {
  commandId: 'enable-east',
  expectedRevision: 1,
  expectedProviderSequence: 0,
  expectedDrainSequence: 0,
};
const checked = providerSwitchOnCommandSchema.parse(command);
```

## Where to read more

See the [field contract](README.robot.md), [source guide](src/README.md)
and [examples](test/README.md).
