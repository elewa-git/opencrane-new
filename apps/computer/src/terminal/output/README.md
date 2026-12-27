# Terminal output

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Desktop terminal](../README.md) › Terminal output

**Watching an assistant work**

The executor returns output in chunks → **Chunks are matched and filtered** → The terminal shows the latest snapshot

Command output often arrives in pieces and can contain hidden control characters. This code
joins each piece to the command that produced it and prepares text the desktop can show. A
viewer then sees a readable history of commands and their completion.

## What it is responsible for

Keep output associated with its command as chunks arrive. Filter unsupported control
sequences before showing text to the viewer.

## Main files

- [terminal-update.ts](terminal-update.ts) checks which fields a native command reports.
- [terminal-mirror.ts](terminal-mirror.ts) tracks the visible commands and their completion.
- [terminal-output-filter.ts](terminal-output-filter.ts) filters the output stream for display.
- [Command history](history/README.md) limits how much output the desktop keeps.
- [terminal-pipe.ts](terminal-pipe.ts) connects the bridge and terminal.
- [executor-output.ts](executor-output.ts) interprets responses from the executor.

## How it connects

The terminal displays the latest snapshot produced here.

The [terminal](../README.md) displays the latest snapshot. The [output
tests](../../../test/terminal/terminal-output-filter.test.ts) check control characters and partial
sequences.

### Business logic

```mermaid
flowchart TD
  decision{"Is the control sequence supported?"} -->|Yes| yesPath["Keep it for display"]
  decision -->|No| noPath["Filter it out"]
```

- Output stays with its own command as chunks arrive.
- Unsupported control sequences are filtered before text is shown.
- The desktop keeps a limited amount of output.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/terminal/terminal-output-filter.test.ts
```
