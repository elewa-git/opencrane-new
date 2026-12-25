# Terminal history

Keep recent command output short enough to display.

## What it is responsible for

Keep the final characters of long output without splitting a character.
Mark where earlier text was omitted.

## Main files

[Output limits](terminal-output.ts) bound both command history and displayed text.
[Output types](terminal-output.types.ts) keep command identity and completion
flags with each snapshot. The [desktop view](terminal-snapshot.types.ts)
contains only the masked command, recent output and its result.

## How it connects

The [output reader](../executor-output.ts) and [desktop mirror](../terminal-mirror.ts)
apply the same limits before showing a command on screen.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/output/executor-output.test.ts
```
