# Assistant workspace test helpers

Open the conversation workspace with a known history and observe what the browser sends.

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

The [workspace scenarios](../../../../src/app/features/conversations/workspace/README.md)
choose the replies. The checks reuse the [conversation helpers](../README.md) and
the request contracts from Protocol.

## How to run or test it

Run the matching Angular tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/**/*.spec.ts'
```
