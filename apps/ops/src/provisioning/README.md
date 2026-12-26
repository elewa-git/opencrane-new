# Prepare event delivery

An operator runs this command when setting up a silo. Workers can then resume
event delivery from the last event the dispatcher acknowledged.

## What it is responsible for

Prepare the event stream and the durable consumer in NATS. A durable consumer
records how far delivery has progressed. Only the setup job needs permission
to create them. Workers keep their own credentials.

## Main files

[provision.ts](provision.ts) opens the operator connection and closes it even
when NATS rejects a request. [openssl.ts](openssl.ts) runs OpenSSL during
installation to prepare NATS credentials and separate identities for Server
and Agent Gateway. It keeps private package paths out of command arguments.

## How it connects

[Ops](../../README.md) uses [Event Store](../../../../libs/event-store/README.md)
to choose the certificate identities and prepare the stream. [Handlers](../../../../libs/handlers/README.md) sets up
the consumer that delivers events to the dispatcher.

## How to run or test it

From the repository root, check the command against a disposable event store.

```sh
nice -n 10 node --test --test-name-pattern "certificate issuer" infra/package/chart.test.mjs
nice -n 10 npx vitest run libs/handlers/main/test/runtime.test.ts -t 'fresh production provisioning'
```
