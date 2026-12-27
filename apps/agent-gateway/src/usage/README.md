# Gateway usage reports

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway connections](../README.md) › Gateway usage reports

**Reporting paid model usage**

Record provider usage → **Pass on checked reports** → Let Budget work out the charge

Budget needs a record of what each paid model request used, even when the gateway is
closing. A reader follows the gateway's usage file and passes checked provider reports to
Budget in order. It remembers the first unconfirmed position so the final read can continue
from there.

## What it is responsible for

Remember the first unconfirmed byte between polls and the final read.
Send only provider reports to Budget. Keep tool observations and denials
in the Gateway's own log.

## Main files

- [The reader](reader.ts) gives the child its file path. It stops on a
  failed report and checks for a partial line after the child closes.
- [The private client](client.ts) sends one report over mutual TLS and
  checks the permit in the receipt. Only tests use this connection.

## How it connects

The launcher supplies the reader to the active Budget writer, which works out the charge
from the reported usage and the price saved with the permit.

The [launcher](../../../../infra/dev-stack/private-gateway.ts) supplies
the reader to the process holding the Budget lease. The installation uses
the [local reporter](../../../../libs/budgets/settlement/README.md).
The test client uses the same [bounded request](../commands/budget-request.ts)
as spending changes, with separate certificates and no member token.

### Business logic

- Only provider reports go to Budget, while tool observations and denials stay in the
  Gateway's own log.
- A failed report stops the reader at that point.
- After the gateway process closes, the reader checks for an unfinished final line.
- The separate network client is used only by tests and checks that each receipt names the
  right permit.

## How to run or test it

Run `nice -n 10 npx vitest run apps/agent-gateway/test/usage` from the root.
The [Budget tests](../../../budget/test/usage/README.md) also check replay,
lease loss and final delivery against a real writer.
