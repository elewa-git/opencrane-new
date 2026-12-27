# Reading a budget reply

Check who carries a signed command and what the reply proves about a change.

## What it is responsible for

Verify the two private certificates before a command crosses a connection.
Validate the writer’s receipt and its recorded stop without assuming the
current spending summary still describes the original amount.

## Main files

[Command replies](command-reply.ts) check the HTTP status and the fields
returned to an administrator. [Transport](command-transport.ts) checks
each [private identity](command-transport.types.ts) against its role and issuer.
Spending changes, usage and settlement require separate issuers.
[Shared checks](../../../secrets/certificates/src/peers.ts) confirm the
role and the permitted use of each leaf certificate.
For a private Service it uses [Certificates](../../../secrets/certificates/src/service-name.ts)
to bind the writer to a single name in the installation namespace.

## How it connects

The [reply package](../README.md) reads [spending contracts](../../../protocol/models/budgets/README.md)
and [replay records](../../replay/README.md). It opens no connection.

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/commands/test` at the root.
