# Page selection and browser history

Display the screen for the current address after the app has checked whether the
member needs to finish setup.

## What it is responsible for

Choose the screen and its surrounding menus. Release the previous page when the
person moves to another address, including with the Back or Forward buttons.

## Main files

- [Page component](app-page.component.ts) selects the requested feature.
- [Page template](app-page.component.html) shows the current progress or page.
- [Page styles](app-page.component.css) set the layout of the page container.
- [Navigation check](app-navigation.spec.ts) exercises internal navigation and history.

## How it connects

The [root component](../app.component.ts) listens for browser history changes.
The [page store](../../../state/navigation/workspace/app-page.store.ts) checks entry
and stops work when a different page replaces the current one.
Each [feature](../features/README.md) owns the rest of its screen.

## How to run or test it

Run the browser history check and the app tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include=src/app/navigation/app-navigation.spec.ts --include=src/app/app.component.spec.ts
```
