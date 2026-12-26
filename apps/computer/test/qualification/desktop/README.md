# Desktop and document checks

Test the desktop, terminal and installed document tools.

## What it is responsible for

Run the shell as the tool user. Check the read-only display and make sure the shell
cannot read a credential by replacing the display socket.

## Main files

- [desktop.mjs](desktop.mjs) launches the browser as the tool user and checks that private
  credentials are unreadable.
- [document.py](document.py) creates and converts local documents without downloading sample
  files.
- [display-attacks.mjs](display-attacks.mjs) checks that another user cannot replace the display
  socket or its lock.
- [terminal-window.py](terminal-window.py) exercises the installed terminal widget and its
  read-only controls.

## How it connects

The [image runner](../../run.mjs) sends the browser and document checks to the running Pod.
The display and terminal tests use the local Computer image.

## How to run or test it

With the Computer test image available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/desktop/display-attacks.test.ts`.
