# Model access

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Model access

**Giving people access to models**

Choose a recipient → **Check the access change** → Follow it taking effect

## What this is

An administrator may want a team to start using a model, or need to change its access later.
Saving that decision and seeing it take effect are two separate moments. These checks help
the editor show which stage the change has reached.

## Where it fits

The model editor and the Admin permissions service both use these checks, and the tool
catalogue describes recipients with the same fields.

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

### Business logic

```mermaid
flowchart TD
  decision{"Does the receipt prove the change was saved?"} -->|Yes| yesPath["Follow the change's progress"]
  decision -->|No| noPath["Leave the change unconfirmed"]
```

- A change can apply to a member, a team or an assistant.
- A grant is confirmed only when the receipt identifies the command, model and recorded
  change.
- An incomplete receipt leaves the change unconfirmed, and a reported failure does not prove
  a grant.
- After a confirmed save, the editor asks how far the directory and permissions have caught
  up.
- The service handling the request checks the administrator's role, because these checks
  cannot do so.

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
