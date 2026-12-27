# A running private turn

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Server](../../../../../README.md) › [Server request and recovery tests](../../../../README.md) › [Server test fixtures](../../../README.md) › [Memory tool fixtures](../../README.md) › [Memory delivery fixtures](../README.md) › A running private turn

**Checking delivery of private Memory**

Load one fact into an active conversation → **Change the fact or its permission** → Check whether the reply continues or stops

A member's access can change while an assistant is already working. This setup provides a
running conversation with one loaded fact, so a test can edit that fact or remove a
permission at a known point. A failure could mean that the assistant carried on with
outdated access, or that a resumed session received the wrong text or missed a stop request.

## What it is responsible for

Create a private scope, prepare the turn and connect a test Computer. Let
the bridge and event handlers decide whether that turn is still allowed.
Release the connection, keys and temporary stores after the test.

## Main files

- [Installation](installation.ts) prepares the member, selected fact, grants,
  projection and Computer connection.
- [Turn operations](turns.ts) change a fact or grant, run the next poll and
  observe a completed reply.
- [Local services](../observation/README.md) let the test observe file, process and socket calls.
- [Private replies](replay.ts) hold back acknowledgement and check whether
  a resumed session receives the same text or a stop request.
- [Examples](examples.ts) name the expected messages and competing changes.

## How it connects

Polling and access tests share this setup. After a change, they trigger the next check and
see whether the Server lets the turn continue.

The [polling tests](../../../../memory/delivery/polling/README.md) and
[access tests](../../../../memory/delivery/access/README.md) use the same bridge.
They use NATS for events and PostgreSQL for the facts that Server reads.

## How to run or test it

Run the [polling checks](../../../../memory/delivery/polling/README.md)
and the [access checks](../../../../memory/delivery/access/README.md)
against the temporary Server services.
