# Stopping a turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Stopping a turn

**Stopping an assistant reply**

Receive the stop request → **Clear output and withdraw access** → Confirm the stop

Someone may want to halt one reply while other conversations on the same Computer carry on.
This step withdraws that single turn, clears its private output and tells Codex to interrupt
the matching work.

## What it is responsible for

Clear private output before confirming a stop. Keep the original turn and thread
together so a delayed message cannot interrupt a replacement.

## Main files

[Turn stops](turn-stops.ts) clears text held for replay, withdraws access and tells
Codex to interrupt the matching turn. Repeated stops share the same pending request.
The [stop controls](stop.types.ts) describe which reports, permissions and running
processes the Computer can use when a stop arrives.

## How it connects

The turn runner passes on the bridge's stop request, and the report journal supplies the
held text that must be cleared.

The [turn runner](../turn-runner.ts) accepts the request from the bridge.
The [report journal](../../reports/report-journal.ts) holds text for replay.
[Thread loading](../threads/README.md) owns access while a session is being prepared.

### Business logic

```mermaid
flowchart TD
  decision{"Stop already pending?"} -->|Yes| yesPath["Share that request"]
  decision -->|No| noPath["Begin stopping the turn"]
```

- Private output is cleared before the stop is confirmed.
- The original turn and thread stay paired, so a delayed message cannot interrupt a
  replacement turn.
- Repeated stops for the same turn share one pending request.

## How to run or test it

Run the interruption tests from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-stop.test.ts
```
