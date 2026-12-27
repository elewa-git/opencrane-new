# Default model for chat

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Default model for chat

**Setting up chat for an organisation**

Save a default model → **Review the revision and pause** → Ask Server to enable calls

## What this is

An administrator may be about to switch on chat while a colleague changes the same provider.
The command must therefore name the revision and pause the administrator reviewed. This
package checks that those details are present and valid, so Models can later spot settings
that have changed.

## Where it fits

Web and the setup clients use these checks to read the saved default, then Server checks the
command before Models compares it with current records.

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

### Business logic

- A missing default may mean the worker has yet to record it, so direct setup waits for the
  saved choice.
- The switch-on command must carry the provider revision, the provider position and the
  position of the last pause.
- Commands with missing, extra or invalid fields are rejected.
- Passing these checks does not switch on calls, because Models decides whether they can
  begin.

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
