# Reading a budget reply

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Spending limit replies](../README.md) › Reading a budget reply

**Managing spending limits**

Verify both services → **Read the budget reply** → Confirm the saved change

A reply should prove which spending change was saved and come through a trusted service.
This code checks both private certificates, then reads the receipt and any recorded stop.
Current spending may already differ from the original amount.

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

Server uses the checked reply to tell an administrator what happened to their change.

The [reply package](../README.md) reads [spending contracts](../../../protocol/models/budgets/README.md)
and [replay records](../../replay/README.md). It opens no connection.

### Business logic

```mermaid
flowchart TD
  decision{"Do both certificates match their roles?"} -->|Yes| yesPath["Accept both identities"]
  decision -->|No| noPath["Refuse the connection"]
```

- Each certificate must match its permitted role, use and issuer.
- A private Service has one exact writer name within its installation namespace.

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/commands/test` at the root.
