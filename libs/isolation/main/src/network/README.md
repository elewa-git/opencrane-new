# Network checks

These checks keep outgoing connections on the approved site and a public network address.

## What it is responsible for

Check the supplied address and the start of the encrypted connection.
Leave permission decisions and the lifetime of the connection to the caller.

## Main files

- [address-policy.ts](address-policy.ts) checks HTTPS addresses and public network ranges.
- [egress-client-hello.ts](egress-client-hello.ts) checks the name in the first TLS message.
- [egress-guard.ts](egress-guard.ts) checks each address and connects to the first one.

## How it connects

[Models](../../../../models/README.md) provides the approved destination.
The [server](../../../../../apps/server/README.md) also checks addresses during tool setup.

## How to run or test it

Run the connection tests from the repository root with local sockets available.

```sh
nice -n 10 npx vitest run libs/models/main/test/egress-guard.test.ts
```
