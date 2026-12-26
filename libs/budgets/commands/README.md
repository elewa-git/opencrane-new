# Spending limit replies

## What this is

Check the reply to a signed spending limit change.
An administrator can confirm an earlier change after losing the first reply,
even if the organisation has since set another limit.

## Where it fits

[Server](../../../apps/server/src/integrations/README.md) sends the command
to Agent Gateway. This [Budgets](../README.md) package checks the response
in memory. Only the [writer](../../models/main/src/budgets/README.md) saves
a limit. The reader cannot spend, issue a stop or write an event.

```mermaid
flowchart LR
  server["Server"] -.-> reply["Spending limit replies"]
  reply -.-> limits["Budget events"]
  reply -.-> choices["Budget contracts"]
  reply -.-> stops["Budget replay"]
  reply -.-> receipts["Append results"]
```

## What it is responsible for

- Match the saved limit, payer, member and command ID to the signed request.
- Require a stop to identify the change that caused it.
- Keep a stale revision separate from a refusal or an unavailable payer.

## Processes it handles

When a reply is lost, the writer can return the original event alongside
newer spending totals. The [reply check](src/command-reply.ts) compares the
request to the receipt. It reads the current totals separately. If the
receipt is incomplete, the caller can look up the original command.

## How to run or test it

Run the examples from the repository root. They need no database.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-commands
nice -n 10 npx vitest run libs/budgets/commands/test
```

Check a response using the same command that Server signed.

```ts
import { budgetReply } from '@opencrane/budgets-commands';

async function readLimit(response: Response)
{
  const command = {
    commandId: 'limit-change', scope: 'global' as const,
    ceilingCents: 5000, expectedSequence: 2,
  };
  return budgetReply(response, command, 'admin');
}
```

## Where to read more

See the [private reply fields](README.robot.md), [source guide](src/README.md)
and [test guide](test/README.md). [Spending contracts](../../protocol/models/budgets/README.md)
describe the editor. [Replay](../replay/README.md) defines the stop records.
