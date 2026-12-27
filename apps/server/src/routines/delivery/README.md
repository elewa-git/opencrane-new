# Deliver or interrupt a routine turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Routines in Server](../README.md) › Deliver or interrupt a routine turn

**Running a scheduled routine**

Prepare the turn → **Send it to the Computer** → Confirm or recover the outcome

Once a routine turn is prepared, it has to reach the Computer that will do the work. This
step makes a single checked attempt to send it. New automatic dispatch remains disabled.

## What it is responsible for

Check leadership, the selected company account and the admitted attempt.
A lost reply can mean the Computer received the turn. In that case request
a stop and keep the run occupied until its outcome is known. New automatic
dispatch remains disabled.

## Main files

- [Composition](routine-composition.ts) connects preparation to a sender.
- [Budget owner](routine-delivery-owner.ts) binds the current leader to its silo.
- [Sender](routine-sender.ts) checks release and the Computer’s start report.
- [Unconfirmed delivery](routine-delivery-stop.ts) records a stop request.
- [Bridge](routine-bridge.ts) tracks accepted turns for interruption on this socket.

## How it connects

The chat bridge supplies the Computer connection, and recovery can act on any stop saved
here.

The [chat bridge](../../chat/routines/README.md) supplies a connection.
[Preparation](../preparation/README.md) checks who may use it. The
[company checks](../restrictions/routine-company-preflight.ts) verify the chosen tool
and account. [Recovery](../recovery/README.md) can act on a saved stop.

### Business logic

```mermaid
flowchart TD
  decision{"Start confirmed by the Computer?"} -->|Yes| yesPath["Follow the accepted turn"]
  decision -->|No| noPath["Request a stop and wait"]
```

- Leadership, the selected company account and the admitted attempt are checked before
  sending.
- A lost reply may mean the Computer received the turn, so a stop is requested and the run
  stays occupied until its outcome is known.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/sender
```
