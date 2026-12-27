# Desktop terminal

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Desktop terminal

**Watching an assistant work**

The assistant runs a command → **The desktop terminal shows its output** → The viewer follows the result

Someone watching the assistant's desktop may want to see the commands it runs. This code
opens a terminal window that shows those commands and their output. The window is read-only,
so it serves as a view of the work.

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

The desktop starts the display, and the bridge sends command updates through the output
handlers.

The [desktop](../desktop.ts) starts the display. The [bridge](../bridge.ts) connects command
updates to the [output handlers](output/README.md).

### Business logic

- The window starts with a fixed command, and the expected terminal process is checked.
- Each display has an identified active owner and stays separate from other computers.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/desktop/terminal-desktop.test.ts
```
