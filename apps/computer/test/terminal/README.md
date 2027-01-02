# Terminal output

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Terminal output

**Watching an assistant's command on the desktop**

Start a command → **Filter and limit its output** → Show the last update

People can watch a command on the Computer's desktop while it runs. Its output must be
filtered, kept within a size limit and shown in the right order, including the final update.
A failure in these checks could mean that unsuitable content appears on screen, the display
receives too much text or the ending is lost.

## What it is responsible for

The desktop can show a command while it runs. These checks follow the output through
filtering, size limits and the last update.

## Main files

- [Terminal completion](terminal-completion.test.ts)
- [Terminal mirror](terminal-mirror.test.ts)
- [Terminal output filter](terminal-output-filter.test.ts)
- [Terminal output limit](terminal-output-limit.test.ts)
- [Terminal pipe](terminal-pipe.test.ts)

## How it connects

Developers changing the terminal code use these checks to confirm what a viewer would see
from the first output to the last.

Follow the checks into [the terminal code](../../src/terminal/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/terminal
```
