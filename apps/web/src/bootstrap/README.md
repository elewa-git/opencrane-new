# Browser startup

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website startup and styles](../README.md) › Browser startup

**Opening the website in a browser**

Load the validation settings → **Start the application** → Choose the first page

Opening OpenCrane in a browser involves a short start-up stage before any page can appear.
This code starts the application once. If something goes wrong that early, it reports the
original cause so a developer can find it in the browser.

## What it is responsible for

Start the website once. Preserve the original cause of a failed import or a
rejected startup promise so a developer can diagnose it in the browser.

## Main files

- [Startup](startup.ts) passes the root component and app settings to Angular.
- [Error reporting](startup-error.ts) handles failures before Angular can show a page.
- [Startup checks](startup-error.spec.ts) cover successful loading and failed promises.

## How it connects

The browser entry point loads this code after the validation settings, and the root
component then selects a page.

The [browser entry point](../main.ts) loads [validation settings](../csp.ts)
before it imports this code. The [root component](../app/app.component.ts) then
selects a page. The [test pages](../../test/pages/README.md) use the same error reporter.

### Business logic

```mermaid
flowchart TD
  decision{"Did the application start?"} -->|Yes| yesPath["The root component selects a page"]
  decision -->|No| noPath["The original cause is reported"]
```

- A failed start is reported even when the first page cannot open.
- The original cause is kept for both a failed import and a rejected start-up.

## How to run or test it

Run the startup checks from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include=src/bootstrap/startup-error.spec.ts
```
