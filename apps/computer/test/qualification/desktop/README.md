# Desktop and document checks

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer image checks](../README.md) › Desktop and document checks

**Checking a Computer image before use**

Start the built Computer → **Try its desktop and document tools** → Check that credentials stay unreadable

An assistant needs a working browser, terminal and set of document tools, while private
credentials must stay out of the tool user's reach. These checks open the desktop, create
and convert documents, and try to replace the display connection. A failure could mean that
a tool is broken, a read-only display accepts control or a credential can be read.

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

The image runner sends the browser and document checks to a running Computer, while the
display and terminal tests use the local image.

The [image runner](../../run.mjs) sends the browser and document checks to the running Pod.
The display and terminal tests use the local Computer image.

## How to run or test it

With the Computer test image available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/desktop/display-attacks.test.ts`.
