# Assistant workspace test helpers

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website and browser tests](../../../README.md) › [Website test helpers](../../README.md) › [Conversation test messages and receipts](../README.md) › Assistant workspace test helpers

**Checking conversations**

Open a known history → **Capture what the browser sends** → Deliver the next update

An assistant workspace changes as messages, approvals and connection updates arrive. These
helpers start each scenario with a new component, a simulated socket and no pending
approvals. A failure can mean that the workspace sent the wrong request or responded
incorrectly to an update or countdown.

## What it is responsible for

Supply a new component and socket for each scenario. Check requests and let the
test decide when a message, approval or connection update arrives.

## Main files

- [Workspace fixture](workspace-fixture.ts) mounts the component and starts with no
  pending approvals.
- [Request capture](workspace-capture.ts) records requests and delivers simulated
  socket events using the [test reply types](workspace-capture.types.ts).
- [Workspace clock](workspace-clock.ts) advances countdowns and the animation frames
  that jsdom schedules on the same timer.
- [Command checks](workspace-command.validator.ts) read the fields expected by each route.

## How it connects

The workspace scenarios choose each reply and when it arrives, then check the requests that
the browser sent.

The [workspace scenarios](../../../../src/app/features/conversations/workspace/README.md)
choose the replies. The checks reuse the [conversation helpers](../README.md) and
the request contracts from Protocol.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/**/*.spec.ts'
```
