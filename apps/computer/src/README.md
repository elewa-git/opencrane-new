# Inside an assistant computer

This code runs in a person's private computer. It receives work from the
server and reports what happened during each assistant turn.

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

The supervisor and bridge use [Isolation](../../../libs/isolation/main/src/protection/README.md)
to protect their processes from memory dumps.
The [server's computer routes](../../server/src/computers/README.md)
manage the server side of the connection. The [computer package](../README.md)
explains the image and the [tests](../test/README.md) exercise the processes
inside it.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w apps/computer
```
