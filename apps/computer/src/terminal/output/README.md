# Terminal output

Turn executor output into the command history that the desktop can display.

## What it is responsible for

Keep output associated with its command as chunks arrive. Filter unsupported control
sequences before showing text to the viewer.

## Main files

- [terminal-mirror.ts](terminal-mirror.ts) tracks the visible commands and their completion.
- [terminal-output-filter.ts](terminal-output-filter.ts) filters the output stream for display.
- [terminal-output.ts](terminal-output.ts) associates output with the current process.
- [terminal-pipe.ts](terminal-pipe.ts) connects the bridge and terminal.
- [executor-output.ts](executor-output.ts) interprets responses from the executor.

## How it connects

The [terminal](../README.md) displays the latest snapshot. The [output
tests](../../../test/terminal-output-filter.test.ts) check control characters and partial
sequences.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/terminal-output-filter.test.ts
```
