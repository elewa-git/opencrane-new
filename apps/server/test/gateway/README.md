# Private gateway tests

A computer with a permit must reach the relay only while the port is open.

## What it is responsible for

Check the actual socket the private launcher gives to Models. The
[Models tests](../../../../libs/models/main/test/egress-relay.test.ts) check
single use, loss of access, expiry and failed startup.

## Main files

[The listener test](relay-listener.test.ts) opens a local connection,
checks where the listener accepted it and tries again after shutdown.

## How it connects

The [listener](../../src/gateway/relay-listener.ts) uses a temporary TCP
port on the local machine. This test needs no external provider or credentials.

## How to run or test it

Run from the repository root on a host that permits local TCP connections.

```sh
nice -n 10 npx vitest run apps/server/test/gateway
```
