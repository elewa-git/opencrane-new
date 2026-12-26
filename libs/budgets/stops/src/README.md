# Reading stops for a turn

Check the allowance for work in progress and explain when a limit stopped it.

## What it is responsible for

Read saved events under the caller's deadline. Keep the first spending stop
for each unfinished turn. Show the charges for calls from that turn only.

## Main files

- [budget-turn.ts](budget-turn.ts) checks delegated work, finds a stop and orders the calls.
- [pending-budget-stops.ts](pending-budget-stops.ts) selects stops for the Server bridge.
- [budget-stop.types.ts](budget-stop.types.ts) describes a stop and the work it applies to.

## How it connects

[Turn spending stops](../README.md) uses [Budget replay](../../replay/README.md)
to apply each event to a running summary. [Settlement outcomes](../../../events/budgets/main/src/settlements.ts)
distinguish released amounts from calls that may have reached a provider.
The [spending contract](../../../protocol/models/spending/README.md) names
the states shown in chat. The [Server bridge](../../../../apps/server/src/chat/budgets/bridge-budget-stops.ts)
passes the rows it already read and decides when to send another message.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/budgets-stops` from the repository root.
