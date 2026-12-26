# Turn input

Read the turn supplied by Server and assemble the input Codex may receive.

## What it is responsible for

Check the frame and tool definitions before using them. Keep ordinary attachments separate
from private context.

## Main files

- [turn-frame.ts](turn-frame.ts) validates a turn and its permitted tools.
- [turn-frame.types.ts](turn-frame.types.ts) describes the admitted turn, its session settings and the tool server.
- [turn-input.ts](turn-input.ts) builds the input for the chosen session.
- [read-attachment.py](read-attachment.py) reads an attachment as the workspace user.

## How it connects

The [turn runner](../README.md) calls these checks. The [workspace](../../files/README.md) is
responsible for receiving the files first.
[Memory text](../../../../../libs/events/memory/text/README.md) checks the approved persona.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-tools.test.ts
```
