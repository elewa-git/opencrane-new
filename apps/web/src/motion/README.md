# Motion in chat and dialogs

Keep shared animation names and timing consistent across the website.

## What it is responsible for

Define how messages and panels enter and leave the screen. Feature components
choose when to show each element.

## Main files

- [Chat motion](chat-motion.css) defines the animations for chat and the loading indicator.
- [Overlay motion](overlay-motion.css) defines the animations for dialogs and panels.

## How it connects

The [shared stylesheet](../styles.css) imports both files. The [chat screens](../app/features/conversations/README.md)
and [dialog controls](../app/elements/dialogs/README.md) use these rules in the browser.

## How to run or test it

Build the website and check the loader in Chromium from the repository root.

```sh
nice -n 10 npm run build -w apps/web
nice -n 10 node scripts/check-fold-loader.mjs
```
