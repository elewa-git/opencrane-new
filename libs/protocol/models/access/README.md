# Model access

## What this is

Check who can use a model and how an administrator can change that access.
The editor needs to distinguish the last saved grant from a change that
has taken effect. A reply can report a failure without proving a grant.

## Where it fits

These [model contracts](../README.md) connect the
[Web editor](../../../../apps/web/state/models/providers/access/README.md) to
[Admin permissions](../../../admin/permissions/README.md). The same fields
describe a recipient in the [tool catalogue](../../../tools/catalogue/README.md).
The checks run in memory on either side of HTTP. The handler checks the
administrator's role and reads or writes the event store.

```mermaid
flowchart LR
  web["Web<br/>model editor"] -->|grant request| admin["Admin permissions<br/>check membership"]
  web -.-> checks["Protocol<br/>model access"]
  admin -.-> checks
  tools["Tool catalogue<br/>grant rows"] -.-> checks
  checks -.-> grants["Events Grants<br/>recipients and actions"]
  checks -.-> ids["Events Providers<br/>model names"]
  checks -.-> progress["Receipts<br/>saved changes"]
```

## What it is responsible for

- Check recipient searches and the pages returned to the editor.
- Keep the source of a grant separate from its current state.
- Require the command, model and recorded change before confirming a grant.

## Processes it handles

An administrator chooses a member, team or assistant and requests a change.
The editor checks the receipt, then asks how far the directory and permissions
have caught up. An incomplete receipt leaves the change unconfirmed.

## How to run or test it

Run the checks from the root. No customer installation or provider account is needed.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-access
nice -n 10 npx vitest run libs/protocol/models/access/test
```

For example, check the first page of possible recipients.

```ts
import { modelAccessCandidatesQuerySchema } from '@opencrane/protocol-models-access';

const page = modelAccessCandidatesQuerySchema.parse({ kind: 'member' });
```

## Where to read more

Read the [fields and limits](README.robot.md), [implementation](src/README.md)
and [receipt examples](test/README.md). The [grant events](../../../events/grants/README.md)
explain what the saved operation means.
