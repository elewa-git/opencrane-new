# Standalone browser test pages

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website and browser tests](../README.md) › Standalone browser test pages

**Checking the website**

Build a standalone page → **Open one view in Chromium** → Inspect its display and input

Testing the desktop viewer or a drawer should not require a signed-in workspace. These small
pages open one view at a time with the same components and styles as the website. A failure
points to a problem with starting, displaying or using that view.

## What it is responsible for

Show the desktop viewer and overlay controls with the same components and styles
as the website. Keep these entry points out of the normal application build.

## Main files

- [Desktop viewer](live-view-main.ts) loads the computer screen for pixel and input checks.
- [Overlays](overlays-main.ts) opens drawers at the screen sizes used in visual checks.

## How it connects

The browser tests open these pages to check pixels, input and drawer sizes, and the normal
application build leaves them out.

Both pages use the [startup check](../../src/bootstrap/startup-error.ts) to report failures.
The [test build configuration](tsconfig.json) includes both pages.
The [chat browser tests](../conversations/chat-browser.test.ts) exercise the viewer.

<details>
<summary>Technical details</summary>

Boot one Angular view at a time so Chromium can exercise it without a signed-in workspace.

</details>

## How to run or test it

Build the desktop viewer and run the drawer check from the repository root.

```sh
nice -n 10 npm run build:live-view-test -w apps/web
nice -n 10 npm run visual:f2-drawers
```
