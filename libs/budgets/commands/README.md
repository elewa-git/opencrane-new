# Spending limit replies

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Budgets](../README.md) › Spending limit replies

**Managing spending limits**

Send a signed change → **Check the reply** → Show the confirmed limit

## What this is

After changing a spending limit, an administrator needs to know that the reply belongs to
their request. This package compares the reply with the signed change and checks which
services may carry it. An earlier change can still be confirmed after a newer limit has been
set.

## Where it fits

[Server](../../../apps/server/src/integrations/README.md) sends the command
to Agent Gateway. This [Budgets](../README.md) package checks the response
in memory. Gateway and the Budget listener can also use it to check each
other’s identity before sending a command. Only the [writer](../../models/main/src/budgets/README.md) saves
a limit. The reader cannot spend, issue a stop or write an event.

```mermaid
flowchart LR
  server["Server"] -.-> reply["Spending limit replies"]
  gateway["Agent Gateway"] -.-> reply
  dispatcher["Dispatcher"] -.-> reply
  writer["Budget listener"] -.-> reply
  reply -.-> limits["Budget events and contracts"]
  reply -.-> stops["Budget replay and append results"]
  reply -.-> names["Certificate names and roles"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the receipt complete?"} -->|Yes| yesPath["Compare with request"]
  decision -->|No| noPath["Look up original command"]
```

- The saved limit, payer, member and command ID must match the signed request.
- A stop must identify the change that caused it, and current totals are read separately
  from the receipt.
- Both services must prove their identity, and a certificate alone cannot authorise a
  spending change.
- Spending changes, usage and settlement each have their own certificate issuer, and only
  temporary test setups configure the separate private Service connection.

## What it is responsible for

- Require separate certificates for the Gateway client and the Budget listener.
- Keep the dispatcher’s right to report an event separate from spending changes.
- Keep usage reports on their own connection to the writer.
- Match the saved limit, payer, member and command ID to the signed request.
- Require a stop to identify the change that caused it.
- Keep a stale revision separate from a refusal or an unavailable payer.

## Processes it handles

The [connection checks](src/command-transport.ts) require both peers to prove
their identity. Spending changes, usage and settlement each have a dedicated issuer.
Server still signs the spending change. A certificate on its own cannot authorise a change.
For a private Service, [Certificates](../../secrets/certificates/README.md)
checks the role and builds the exact name from the installation namespace. Only disposable
fixtures configure this separate connection.

When a reply is lost, the writer can return the original event alongside
newer spending totals. The [reply check](src/command-reply.ts) compares the
request to the receipt. It reads the current totals separately. If the
receipt is incomplete, the caller can look up the original command.

## How to run or test it

Run the examples from the repository root. They need no database.

```sh
nice -n 10 npm run typecheck -w @opencrane/budgets-commands
nice -n 10 npx vitest run libs/budgets/commands/test
nice -n 10 node --experimental-strip-types --test infra/dev-stack/key-check-certificates.test.ts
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
