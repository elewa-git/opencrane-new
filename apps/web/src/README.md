# Website startup and styles

This folder takes the browser from the first HTML document to a running
Angular application with the shared OpenCrane styles.

## What it is responsible for

Load the browser settings before importing the application, then start the
root component. Keep site-wide styles here so a new page inherits the same
typography and motion rules.

## Main files

- [index.html](index.html) supplies the opening document.
- [main.ts](main.ts) loads [csp.ts](csp.ts) so validation works when the browser blocks generated code.
- [startup.ts](startup.ts) starts Angular. A [shared handler](startup-error.ts)
  reports failures while loading or starting the app, before the page can show them.
- [styles.css](styles.css), [chat-motion.css](chat-motion.css) and [overlay-motion.css](overlay-motion.css) define shared appearance and motion.
- [Pages and controls](app/README.md) choose the view and handle interaction.

## How it connects

The [website package](../README.md) builds this code and copies the
[public files](../public/README.md). See the [website tests](../test/README.md)
for checks that exercise the built site.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run build -w apps/web
```
