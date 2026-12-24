# Stopping a turn

Withdraw one turn without stopping other conversations on the same Computer.

## What it is responsible for

Clear private output before confirming a stop. Keep the original turn and thread
together so a delayed message cannot interrupt a replacement.

## Main files

[Turn stops](turn-stops.ts) clears text held for replay, withdraws access and tells
Codex to interrupt the matching turn. Repeated stops share the same pending request.
The [stop controls](stop.types.ts) describe which reports, permissions and running
processes the Computer can use when a stop arrives.

## How it connects

The [turn runner](../turn-runner.ts) accepts the request from the bridge.
The [report journal](../../reports/report-journal.ts) holds text for replay.
[Thread loading](../threads/README.md) owns access while a session is being prepared.

## How to run or test it

Run the interruption tests from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-stop.test.ts
```
