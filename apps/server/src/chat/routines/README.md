# Routine hand-off

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Routine hand-off

**Handing a routine to an assistant**

Routine request already exists → **Prepare the right thread** → Computer confirms the start

A routine request needs to reach the right assistant computer and thread. This part checks
that the computer is ready, prepares the thread and waits for confirmation of the start.
Scheduling happens elsewhere, and automatic execution stays disabled.

## What it is responsible for

Keep the start acknowledgement on the live connection. Cancel the pending
start if its owner leaves or the exact turn stops. These files do not
schedule work.

## Main files

[Wake](routine-wake.ts) checks that the recorded generation is ready.
[Thread preparation](routine-thread.ts) prepares or cancels the routine
thread. [The start handler](routine-start.ts) waits for the matching response.

## How it connects

The server's routine sender and the chat connection use these steps to hand over a request
that already exists.

The [Server sender](../../routines/delivery/routine-sender.ts) and [chat bridge](../bridge.ts)
use these steps for an existing request. [Computers](../../../../../libs/computers/README.md)
owns the resume operation. See the [hand-off contract](../README.robot.md#routine-hand-off-completion)
for recovery and Stop behaviour.

### Business logic

```mermaid
flowchart TD
  decision{"Did the matching confirmation arrive?"} -->|Yes| yesPath["Confirm the hand-off"]
  decision -->|No| noPath["Leave the start unconfirmed"]
```

- The start confirmation must arrive on the same live connection.
- A pending start is cancelled if its owner leaves or that exact turn is stopped.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/handoff/routine-handoff.test.ts
```
