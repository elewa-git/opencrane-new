# Memory delivery fixtures

Exercise a private Memory request from the Computer through the gateway to the Server.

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

The Computer and Server share [Memory request examples](../../../../../../tests/fixtures/computer/src/memory/README.md).
The request still passes through the gateway and the Server's signature and rights checks.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/recall/recall-backend-delivery.test.ts`.
