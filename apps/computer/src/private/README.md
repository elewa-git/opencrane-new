# Private sessions

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Private sessions

**Running a private assistant session**

The bridge requests a private session → **A dedicated Codex process starts** → The session closes with its connection

Some turns are restricted and need to run apart from ordinary work. This code gives such a
turn its own Codex process on the same computer. It remembers who asked for the launch and
watches the process until it ends.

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

The bridge requests the session, and the computer's entrypoint starts the supervised
process.

The [bridge](../bridge.ts) requests a private session. The [entrypoint](../entrypoint.ts)
starts the supervised child. A disconnected caller cannot keep a private session alive.

### Business logic

```mermaid
flowchart TD
  decision{"Is the controlling connection still open?"} -->|Yes| yesPath["The session may continue"]
  decision -->|No| noPath["Close the process"]
```

- Checks on the Memory recall tools stay tied to this session.
- When the controlling connection goes away, the process is closed.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/private/private-session.test.ts
```
