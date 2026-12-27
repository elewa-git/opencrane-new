# Motion in chat and dialogs

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website startup and styles](../README.md) › Motion in chat and dialogs

**Giving the website a consistent feel**

A feature shows a message or panel → **Shared motion rules set its movement** → The browser plays the animation

Messages, dialogs and side panels all move as they enter or leave the screen. Keeping their
animation names and timings together means a panel opened in one part of the website moves
like a panel in another. The loading indicator in chat is defined here too.

## What it is responsible for

Define how messages and panels enter and leave the screen. Feature components
choose when to show each element.

## Main files

- [Chat motion](chat-motion.css) defines the animations for chat and the loading indicator.
- [Overlay motion](overlay-motion.css) defines the animations for dialogs and panels.

## How it connects

The shared stylesheet brings in these rules, and the chat screens and dialog controls decide
when each element appears.

The [shared stylesheet](../styles.css) imports both files. The [chat screens](../app/features/conversations/README.md)
and [dialog controls](../app/elements/dialogs/README.md) use these rules in the browser.

## How to run or test it

Build the website and check the loader in Chromium from the repository root.

```sh
nice -n 10 npm run build -w apps/web
nice -n 10 node scripts/check-fold-loader.mjs
```
