# Website startup and styles

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Web](../README.md) › Website startup and styles

**Opening the website**

Receive the first HTML document → **Start the application** → Choose the page to show

When someone visits OpenCrane, the browser first receives an opening document. The code here
starts the application inside it and loads the shared typography and motion rules. The
person can then see the page they asked for.

## What it is responsible for

Load the browser settings before importing the application, then start the
root component. Keep site-wide styles here so a new page inherits the same
typography and motion rules.

## Main files

- [index.html](index.html) supplies the opening document.
- [main.ts](main.ts) loads [csp.ts](csp.ts) so validation works when the browser blocks generated code.
- [Browser startup](bootstrap/README.md) starts Angular and reports failures before a page can open.
- [Shared styles](styles.css) load the [motion rules](motion/README.md) for chat and dialogs.
- [Pages and controls](app/README.md) choose the view and handle interaction.

## How it connects

The website package builds this code with the public files, and the website tests check the
built result.

The [website package](../README.md) builds this code and copies the
[public files](../public/README.md). See the [website tests](../test/README.md)
for checks that exercise the built site.

### Business logic

- Browser settings load before the application so that form and data checks still work when
  the browser blocks generated code.
- A startup failure is reported even when it happens before a page can open.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run build -w apps/web
```
