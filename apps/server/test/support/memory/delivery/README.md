# Memory delivery fixtures

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Memory tool fixtures](../README.md) › Memory delivery fixtures

**Checking delivery of private Memory**

Prepare a private turn on a Computer → **Send its Memory request through the gateway** → Check which facts the Server returned

A private fact passes through several services before an assistant can use it. These
fixtures follow that journey from the Computer through the gateway to the Server, and record
the request that arrives. A failure could mean that a permitted fact went missing or that a
fact reached a turn without the right to see it.

## What it is responsible for

Prepare the private turn, record the request that reached the service and check which
facts the Server returned. The fixture cannot grant access by decoding a token.

## Main files

- [Local services](observation/README.md) keep file, process and network
  calls visible to tests that check private Memory delivery.
- [Initial delivery fixtures](initial/README.md) grant access to a private
  scope and observe the requests that prepare and release its contents.
- [Polling fixtures](polling/README.md) connect a Computer to a private turn
  and change a fact or permission while the turn is active.
- [recall-backend.ts](recall-backend.ts) starts the service and pairs it with a Computer.
- [personal-memory-client.ts](personal-memory-client.ts) simulates a personal assistant calling the approved tools.
- [personal-memory-keys.ts](personal-memory-keys.ts) provides a temporary directory for the member's keys.
- [Initial delivery examples](initial-delivery-example.ts) identify a private turn, its grants and the
  changes that must stop delivery.
- [initial-qualification.ts](initial-qualification.ts) builds the initial delivery evidence required by the test.

## How it connects

Delivery tests use the recorded request and returned facts to check the whole path, with
signature and rights checks still made by the Server.

The Computer and Server share [Memory request examples](../../../../../../tests/fixtures/computer/src/memory/README.md).
The request still passes through the gateway and the Server's signature and rights checks.

### Business logic

- Reading the contents of a token does not grant access to a fact.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/recall/recall-backend-delivery.test.ts`.
