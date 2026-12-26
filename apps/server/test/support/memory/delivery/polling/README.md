# A running private turn

Give each delivery test an active conversation on a Computer, with one fact
already loaded. The test can then change a fact or permission at a known point.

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

The [polling tests](../../../../memory/delivery/polling/README.md) and
[access tests](../../../../memory/delivery/access/README.md) use the same bridge.
They use NATS for events and PostgreSQL for the facts that Server reads.

## How to run or test it

Run the [polling checks](../../../../memory/delivery/polling/README.md)
and the [access checks](../../../../memory/delivery/access/README.md)
against the temporary Server services.
