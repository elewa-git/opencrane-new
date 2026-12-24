# Desktop isolation

Protect the display and prevent a terminal from escaping its desktop.

## What it is responsible for

A shell and a graphical application share one desktop. Other users must be unable to connect
to its display or control its terminal.

## Main files

- [Display attacks](display-attacks.test.ts)
- [Display lock](display-lock.test.ts)
- [Terminal desktop](terminal-desktop.test.ts)
- [Terminal environment](terminal-environment.test.ts)
- [Terminal launch](terminal-launch.test.ts)

## How it connects

Follow the checks into [the terminal code](../../src/terminal/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/desktop
```
