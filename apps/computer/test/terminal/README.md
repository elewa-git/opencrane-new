# Terminal output

Limit what a terminal can display and preserve output order when a command ends.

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

Follow the checks into [the terminal code](../../src/terminal/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/terminal
```
