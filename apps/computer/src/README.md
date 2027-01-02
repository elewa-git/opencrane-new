# Inside an assistant computer

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Assistant computers](../README.md) › Inside an assistant computer

**Getting a reply from an assistant**

Server sends work to the computer → **The computer runs the assistant turn** → Server receives progress and results

When someone asks a personal or shared assistant to do a task, the work happens inside that
assistant's own computer. This code starts the desktop and the agent, passes the request to
Codex and sends back progress, files and the final result.

## What it is responsible for

This guide stays outside the computer image. The prompt files ship with it.

It starts the desktop and agent, passes input to Codex and returns progress,
files and final results. It also handles stop requests and checks which
operations the running session can perform.

## Main files

- [entrypoint.ts](entrypoint.ts) starts the computer's processes.
- [Supervisor](supervisor/README.md) tracks protected processes and verifies that work has stopped.
- [JSON readers](json/README.md) check messages before the bridge reads their fields.
- [Executor requests](executor/README.md) describe how file operations use the workspace.
- [Files](files/README.md) receive attachments and return artifacts.
- [Terminal](terminal/README.md) shows command output on the desktop.
- [bridge.ts](bridge.ts) starts the [server connection](bridge/README.md).
- [Reports](reports/README.md) keep the turn history until Server acknowledges it.
- [Turns](turns/README.md) coordinate assistant input, sessions and replies.
- [Gateway](gateway/README.md) handles model and tool requests.
- [Web access](web/README.md) fetches approved pages for the assistant.
- [Private sessions](private/README.md) run restricted turns in a dedicated process.
- [Codex setup](codex/README.md) prepares instructions and a connection for the current session.
- [Prompts](prompts/README.md) supply the instructions used by the assistant.
- [Worker checks](workers/README.md) refuse disabled worker requests.

## How it connects

Server sends work over the connection and uses the returned reports to follow each turn.

The supervisor and bridge use [Isolation](../../../libs/isolation/protection/src/README.md)
to protect their processes from memory dumps.
The [server's computer routes](../../server/src/computers/README.md)
manage the server side of the connection. The [computer package](../README.md)
explains the image and the [tests](../test/README.md) exercise the processes
inside it.

### Business logic

- The computer checks which operations the running session can perform.
- A stop request can end work in progress, and the supervisor verifies that the work has
  stopped.
- Turn reports are kept until Server acknowledges them.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w apps/computer
```
