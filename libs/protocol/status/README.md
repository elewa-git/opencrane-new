# Shared status messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Shared status messages

**Checking an integration**

Service reports its status → **Recognise the status name** → Web shows a notice

## What this is

An integration may still need setup, be part-way through a check or have finished one.
People need a different explanation for each case. This package checks the status name in a
reply before Web displays its explanation.

## Where it fits

Web uses the checked status for account, group and approval notices, and the integration
register uses it before replacing its last successful list.

The [catalogue projection](../../projections/tools/register/src/register-entries.logic.ts) names the
status shown beside an integration. [Web](../../../apps/web/src/app/core/presentation.types.ts)
also uses these names for account, group and approval notices.
This [Protocol](../README.md) package runs in memory wherever a reply is checked.

```mermaid
flowchart LR
  catalogue["Catalogue<br/>saved facts"] -.-> status["Protocol<br/>shared status"]
  web["Web<br/>notices"] -.-> status
  register["Integration rows<br/>reply checks"] -.-> status
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the status recognised?"} -->|Yes| yesPath["Use the checked status"]
  decision -->|No| noPath["Reject the reply"]
```

- Nine service statuses are recognised, and any other name is rejected.
- The service that supplies a result chooses its wording, while each screen decides whether
  to offer a retry.
- An unconfirmed result has its own status, so Web can offer a fresh check without assuming
  success.

## What it is responsible for

Recognise the nine service statuses and reject other names. The service supplying
a result chooses its wording. Each screen decides whether to offer a retry.

## Processes it handles

A tool may need more information before it is ready. The register checks that
status before the browser replaces its last successful list. An unconfirmed result
has a distinct status, so Web can offer a fresh check without assuming success.

## How to run or test it

Run the following commands from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-status
nice -n 10 npx vitest run libs/protocol/status/test
```

Use the shared choices to recognise a result.

```ts
import { sharedStateKindSchema } from '@opencrane/protocol-status';

const checking = sharedStateKindSchema.enum.checking;
```

## Where to read more

- [Source](src/README.md) identifies the status validator.
- [Examples](test/README.md) show the values sent by a service.
- [Contract](README.robot.md) lists the exact wire names.
