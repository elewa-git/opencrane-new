# Private sessions

Connect a restricted turn to a dedicated Codex process on this computer.

## What it is responsible for

Track who requested the launch and close the process when the controlling connection goes
away. Keep Recall tool checks bound to this session.

## Main files

- [private-launch-context.ts](private-launch-context.ts) tracks pending launches for each turn.
- [private-launch.ts](private-launch.ts) exchanges the launch request with the supervisor.
- [private-recall.ts](private-recall.ts) checks the tools and [private owner](recall/README.md).
- [private-session.ts](private-session.ts) routes requests on a dedicated private connection.
- [private-supervisor.ts](private-supervisor.ts) watches the child and handles termination.

## How it connects

The [bridge](../bridge.ts) requests a private session. The [entrypoint](../entrypoint.ts)
starts the supervised child. A disconnected caller cannot keep a private session alive.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/private/private-session.test.ts
```
