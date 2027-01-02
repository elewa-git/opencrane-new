# Assistant turns

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Assistant turns

**Getting a reply from an assistant**

Server's request is accepted → **The computer runs the turn** → A final report closes the turn

A reply from an assistant needs a clear beginning and end. This code guides one reply from
the accepted message to the final report. Along the way it applies permissions, tracks
activity and handles a request to stop.

## What it is responsible for

Apply turn permissions when starting a session, keep track of work in progress and stop
outstanding activity on cancellation.

## Main files

- [turn-runner.ts](turn-runner.ts) coordinates the run and its pending requests.
- [Driver operations](driver/README.md) describe what the bridge supplies to a turn.
- [turn-driver.ts](turn-driver.ts) checks whether local activity may reach the terminal.
- [turn-outcome.ts](turn-outcome.ts) classifies completed work.
- [turn-stop.ts](turn-stop.ts) withdraws access when a turn ends.
- [approval-holds.ts](approval-holds.ts) keeps tool calls paused while an answer is pending.
- [Active turns](active/README.md) tracks pending grants and work that can still be stopped.
- [Model access](access/README.md) keeps permissions with their original turn.
- [Stopping a turn](stop/README.md) handles cancellation and private clearance.
- [Completion](completion/README.md) links native notifications to the final report.
- [Turn input](input/README.md) checks the message, model and allowed attachments.
- [Session selection](sessions/README.md) keeps private processes separate from ordinary work.
- [Codex threads](threads/README.md) load tools and release thread access.

## How it connects

The bridge supplies each request, and the turn's threads connect it to a Codex session.

The [bridge](../bridge/README.md) supplies requests. [Turn input](input/README.md) describes
admitted work and [threads](threads/README.md) connect it to a Codex session.

### Business logic

```mermaid
flowchart TD
  decision{"Has the turn been cancelled?"} -->|Yes| yesPath["Stop its outstanding activity"]
  decision -->|No| noPath["Continue the turn"]
```

- The message, model and allowed attachments are checked as input.
- Tool calls stay paused while an approval answer is pending.
- Private processes stay separate from ordinary work.
- Cancelling a turn stops outstanding activity, and access is withdrawn when a turn ends.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-stop.test.ts
```
