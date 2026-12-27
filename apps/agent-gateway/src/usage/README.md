# Gateway usage reports

Keep the file that records provider usage with the Gateway child that writes it.
Pass checked results to the active Budget writer in order.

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

The [launcher](../../../../infra/dev-stack/private-gateway.ts) supplies
the reader to the process holding the Budget lease. The installation uses
the [local reporter](../../../../libs/budgets/settlement/README.md).
The test client uses the same [bounded request](../commands/budget-request.ts)
as spending changes, with separate certificates and no member token.

## How to run or test it

Run `nice -n 10 npx vitest run apps/agent-gateway/test/usage` from the root.
The [Budget tests](../../../budget/test/usage/README.md) also check replay,
lease loss and final delivery against a real writer.
