# Standalone browser test pages

Boot one Angular view at a time so Chromium can exercise it without a signed-in workspace.

## What it is responsible for

Show the desktop viewer and overlay controls with the same components and styles
as the website. Keep these entry points out of the normal application build.

## Main files

- [Desktop viewer](live-view-main.ts) loads the computer screen for pixel and input checks.
- [Overlays](overlays-main.ts) opens drawers at the screen sizes used in visual checks.

## How it connects

Both pages use the [startup check](../../src/startup-error.ts) to report failures.
The [test build configuration](../tsconfig.live-view.json) includes both pages.
The [chat browser tests](../conversations/chat-browser.test.ts) exercise the viewer.

## How to run or test it

Build the desktop viewer and run the drawer check from the repository root.

```sh
nice -n 10 npm run build:live-view-test -w apps/web
nice -n 10 npm run visual:f2-drawers
```
