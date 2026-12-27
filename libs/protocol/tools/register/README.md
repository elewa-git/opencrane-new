# Integration register

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Integration register

**Overseeing an organisation's tool servers**

Read the server list → **Check each row and its age** → Show the list or the refusal

## What this is

An administrator needs one place to see which tool servers the organisation has, where they
came from and how many tools they offer. This package checks that list, when it was read and
any reason for refusing it.

## Where it fits

The catalogue builds the rows, Server checks the administrator's current permission before
returning them, and Web checks the reply before display.

The [catalogue projection](../../../projections/tools/register/src/register-entries.logic.ts) builds
rows from recorded events. [Server](../../../../apps/server/src/integrations/README.md)
checks the administrator’s current permission before returning them.
The [Web store](../../../../apps/web/state/tools/register/README.md) checks the reply
with this [Protocol](../../README.md) package. These checks run in memory.

```mermaid
flowchart LR
  server["Server<br/>integration routes"] -->|reads| catalogue["Projection<br/>catalogue"]
  web["Web<br/>register and details"] -->|requests list| server
  web -.-> rows["Protocol<br/>register"]
  server -.-> rows
  catalogue -.-> rows
  facts["Catalogue facts and review receipts"] -->|report availability| rows
  rows -.-> status["Protocol<br/>status"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Was access refused?"} -->|Yes| yesPath["Clear the rows"]
  decision -->|No| noPath["Show the latest checked list"]
```

- A tool list that has never been read is shown separately from a known total of zero.
- If a refresh fails after a successful read, Web keeps the dated list while a new check is
  pending.
- A refusal clears the rows and carries a recognised reason.
- A current review tells the administrator which policy applies, while each tool call still
  needs its own permission check for the member and assistant.

## What it is responsible for

- Check the source, version, account label and tool counts on a server.
- Distinguish an unread tool list from a known total of zero.
- Keep the saved review separate from the decision to allow a call.
- Check the time of the read and the status beside each server.
- Recognise the reasons the service can refuse to return the register.

## Processes it handles

A refresh can fail after a successful read. Web keeps the dated list while a new
check is pending. A refusal clears those rows. A checked row describes a server
and its current status. A call still needs a separate permission check.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-register
nice -n 10 npx vitest run libs/protocol/tools/register/test
```

Read an empty register with its check time.

```ts
import { integrationsResponseSchema } from '@opencrane/protocol-tools-register';

const register = integrationsResponseSchema.parse({
  rows: [],
  loadedAt: '2026-10-01T09:40:00.000Z',
});
```

## Where to read more

- [Tool review](../../../tools/review/README.md) returns the saved change and current policy status.
- [Source](src/README.md) lists the row, response and refusal validators.
- [Examples](test/README.md) cover read times, tool counts and refusals.
- [Message details](README.robot.md) describe the exact fields.
- [Tool access](../access/README.md) covers grants and publication.
- [Shared status](../../status/README.md) names the possible service results.
