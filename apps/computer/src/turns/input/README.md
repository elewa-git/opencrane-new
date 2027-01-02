# Turn input

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Turn input

**Answering a chat message**

Receive files and the turn → **Check and assemble the input** → Start the assistant session

A message can arrive with attachments, tool definitions and private context. Before the
assistant sees any of it, this step checks what Server sent and builds the input that Codex
may receive.

## What it is responsible for

Check the frame and tool definitions before using them. Keep ordinary attachments separate
from private context.

## Main files

- [turn-frame.ts](turn-frame.ts) validates a turn and its permitted tools.
- [turn-frame.types.ts](turn-frame.types.ts) describes the admitted turn, its session settings and the tool server.
- [turn-input.ts](turn-input.ts) builds the input for the chosen session.
- [read-attachment.py](read-attachment.py) reads an attachment as the workspace user.

## How it connects

The turn runner calls these checks after the workspace has received the files, then passes
the assembled input to the chosen session.

The [turn runner](../README.md) calls these checks. The [workspace](../../files/README.md) is
responsible for receiving the files first.
[Memory text](../../../../../libs/events/memory/text/README.md) checks the approved persona.

### Business logic

- The turn and its tool definitions must pass their checks before anything uses them.
- Ordinary attachments stay separate from private context, and each attachment is read as
  the workspace user.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-tools.test.ts
```
