# Expire one routine approval

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Expire one routine approval

**Approving routine work**

Save an approval request → **Expire the overdue approval** → Stop the routine work

A routine can pause while its owner decides whether to approve a step. If the saved time
runs out, the approval needs a clear end, even when the owner and the computer bridge are
offline. This internal command records the expiry of one approval.

The command takes one saved request reference and returns a saved event reference. A
separate Stop command can then use that reference to end the routine work. The production
connection is not built yet.

## What this is

This internal server command ends one routine approval when its saved time runs out.
It works while the owner and computer bridge are offline. It does not open the
private review or send work to a tool.

## Where it fits

The command belongs to `apps/server`, the back end. It uses the approval rules in
`libs/models` and returns a saved event reference for the existing Stop command.

```mermaid
flowchart LR
  server["apps/server<br/>back end"] -.-> expiry["routine-approval-expiry<br/>ends one approval"]
  expiry -.-> models["libs/models<br/>approval rules"]
  expiry -->|saves expiry| events["event store<br/>saved history"]
  events -->|confirms saved position| expiry
  stop["routine-approval-stop<br/>ends routine work"] -->|reads saved expiry| events
```

## What it is responsible for

- Check the saved request, owner, occurrence, turn and original expiry time.
- Save expiry once and return the same reference after retry or restart.
- Keep sent or uncertain uses from gaining permission to retry.

Not built yet: finding overdue approvals, scheduled checks and production wiring.
Routine execution remains disabled.

## Processes it handles

A caller supplies one saved request reference. Once its time runs out, the command
checks the routine history and saves expiry. Once the event store confirms the save,
the command returns its reference even if later reads become unavailable.
Another command can then save Stop;
budget cleanup keeps uncertain holds and charges the full late cost.

## How to run or test it

```sh
nice -n 10 npx vitest run apps/server/test/routine-approval-expiry*.test.ts --maxWorkers=1
```

## Where to read more

- [Maintainer details](README.robot.md): exact input, recovery and check results.
- [Server contracts](../../../apps/server/README.robot.md): existing Stop operations.
