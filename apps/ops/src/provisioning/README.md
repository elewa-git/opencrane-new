# Prepare event delivery

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Workers and operator commands](../README.md) › Prepare event delivery

**Setting up an installation**

Operator starts the setup job → **Event delivery is prepared** → Workers begin receiving events

Workers need a reliable place to receive events before they can do anything useful. An
operator runs this step while setting up a silo, which is a single separate installation. It
prepares the event stream and a record of how far delivery has reached.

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

Workers later connect with their own credentials and resume from the last event the
dispatcher acknowledged.

[Ops](../../README.md) uses [Event Store](../../../../libs/event-store/README.md)
to choose the certificate identities and prepare the stream. [Handlers](../../../../libs/handlers/README.md) sets up
the consumer that delivers events to the dispatcher.

### Business logic

- Only the setup job needs permission to create the stream and its delivery record.
- Server and Agent Gateway receive separate identities during installation.
- The operator connection closes even when NATS, the service that carries events, rejects a
  request.

## How to run or test it

From the repository root, check the command against a disposable event store.

```sh
nice -n 10 node --test --test-name-pattern "certificate issuer" infra/package/chart.test.mjs
nice -n 10 npx vitest run tests/integration/handlers/queue/test/runtime.test.ts -t 'fresh production provisioning'
```
