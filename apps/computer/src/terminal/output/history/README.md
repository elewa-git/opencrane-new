# Terminal history

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Assistant computers](../../../../README.md) › [Inside an assistant computer](../../../README.md) › [Desktop terminal](../../README.md) › [Terminal output](../README.md) › Terminal history

**Watching an assistant work**

A command produces long output → **Older text is trimmed and marked** → The desktop shows the recent output

A single command can produce far more text than a desktop window can usefully show. This
code keeps the most recent part and marks where earlier text was left out. Characters at the
cut stay whole, so the remaining text is readable.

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

### Business logic

- Both the command history and the displayed text have limits.
- The terminal view contains only the masked command, its recent output and its result.
- Masking the command does not guarantee that its output contains no private details.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/output/executor-output.test.ts
```
