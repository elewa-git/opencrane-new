# Desktop terminal

Show the assistant's commands and their output in a read-only terminal on the desktop.

## What it is responsible for

Start the window with a fixed command, keep its display separate from other computers and
process input for the terminal view.

## Main files

- [display-lock.ts](display-lock.ts) identifies the active owner of the display.
- [terminal-desktop.ts](terminal-desktop.ts) connects the desktop to terminal updates.
- [terminal-input.ts](terminal-input.ts) reads messages for the terminal.
- [terminal-launch.ts](terminal-launch.ts) describes and checks the expected terminal process.
- [terminal-window.py](terminal-window.py) draws the read-only window.
- [Terminal output](output/README.md) describes the related code.

## How it connects

The [desktop](../desktop.ts) starts the display. The [bridge](../bridge.ts) connects command
updates to the [output handlers](output/README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/desktop/terminal-desktop.test.ts
```
