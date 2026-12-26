# Checking Memory before dispatch

Keep private facts from reaching a model, tool or Computer once a member
withdraws a fact or its permission. A request that was safe at the start
can lose access before the service sends a reply.

## What it is responsible for

Check which facts a turn loaded, when a request can still be stopped and
whether the budget writer recorded a charge. Reject replay of a signed request.
Keep new work possible when a change affects an unrelated fact.

## Main files

- [Dispatch](../../memory-dispatch.test.ts) covers permission, replay and competing calls.
- [Evidence](evidence.test.ts) checks what the event log must contain before
  a caller receives a fact.
- [Withdrawal](withdrawal.test.ts) covers corrections, expiry and changes to
  the caller’s rights, including after a restart.
- [Confirmation](confirmation.test.ts) changes the saved state while the Gateway
  is making its last checks before sending.
- [Release](release.test.ts) checks the last moment a reply or token can be held back.
- [Renewal](renewal/README.md) checks a running turn when its Computer asks
  for a new credential.

## How it connects

The [test installation](../../support/memory/dispatch/README.md) starts a real
Agent Gateway and a local Memory service. The tests read NATS events and
inspect requests received by local model and tool servers. That lets them
distinguish a refused call from a call whose answer was lost.

## How to run or test it

Prepare the [Server test services](../../README.md) and install Agent Gateway
with the [tool setup script](../../../../../spikes/s0-1c-real-model-smoke/scripts/fetch-tools.sh).
Run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-dispatch.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/dispatch
```
