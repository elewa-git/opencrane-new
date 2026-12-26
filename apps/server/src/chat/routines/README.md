# Routine hand-off

Connect an existing routine request to the right computer and thread.

## What it is responsible for

Keep the start acknowledgement on the live connection. Cancel the pending
start if its owner leaves or the exact turn stops. These files do not
schedule work.

## Main files

[Wake](routine-wake.ts) checks that the recorded generation is ready.
[Thread preparation](routine-thread.ts) prepares or cancels the routine
thread. [The start handler](routine-start.ts) waits for the matching response.

## How it connects

The [Server sender](../../routines/delivery/routine-sender.ts) and [chat bridge](../bridge.ts)
use these steps for an existing request. [Computers](../../../../../libs/computers/README.md)
owns the resume operation. See the [hand-off contract](../README.robot.md#routine-hand-off-completion)
for recovery and Stop behaviour.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/handoff/routine-handoff.test.ts
```
