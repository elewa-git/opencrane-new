# Deliver or interrupt a routine turn

Follow one prepared turn from a checked claim to its Computer connection.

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

The [chat bridge](../../chat/routines/README.md) supplies a connection.
[Preparation](../preparation/README.md) checks who may use it. The
[company checks](../restrictions/routine-company-preflight.ts) verify the chosen tool
and account. [Recovery](../recovery/README.md) can act on a saved stop.

## How to run or test it

Use the [Server test services](../../../test/README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/routines/sender
```
