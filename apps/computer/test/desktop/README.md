# Desktop isolation

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Desktop isolation

**Checking the assistant's desktop**

Open the shared desktop → **Attempt access as another system user** → Confirm the attempt fails

An assistant's terminal and graphical applications share one desktop. These tests check that
other system users cannot connect directly to its display or control its terminal. A failure
could let another process interfere with the assistant's work. Members who can read the chat
may still view the desktop through OpenCrane.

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

Maintainers use these results to check the terminal code that launches and protects the
desktop session.

Follow the checks into [the terminal code](../../src/terminal/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/desktop
```
