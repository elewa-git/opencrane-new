# Page selection and browser history

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website startup and styles](../../README.md) › [Website pages](../README.md) › Page selection and browser history

**Opening and moving around the website**

Check whether setup is finished → **Show the page for this address** → Release it when the person moves on

Someone may open OpenCrane from a saved link, follow a menu or press the Back button. Each
time, the website picks the screen that matches the address and places the right menus
around it. Members who still need to finish setup see their progress first.

## What it is responsible for

Choose the screen and its surrounding menus. Release the previous page when the
person moves to another address, including with the Back or Forward buttons.

## Main files

- [Page component](app-page.component.ts) selects the requested feature.
- [Page template](app-page.component.html) shows the current progress or page.
- [Page styles](app-page.component.css) set the layout of the page container.
- [Navigation check](app-navigation.spec.ts) exercises internal navigation and history.

## How it connects

The root component listens for changes in browser history, and each feature fills in the
rest of its own screen.

The [root component](../app.component.ts) listens for browser history changes.
The [page store](../../../state/navigation/workspace/app-page.store.ts) checks entry
and stops work when a different page replaces the current one.
Each [feature](../features/README.md) owns the rest of its screen.

### Business logic

- The app checks whether a member needs to finish setup before it shows the requested
  screen.
- Moving to another address releases the previous page and stops its work.

## How to run or test it

Run the browser history check and the app tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include=src/app/navigation/app-navigation.spec.ts --include=src/app/app.component.spec.ts
```
