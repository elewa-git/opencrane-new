# Dialog focus

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Dialog focus

**Using pop-up forms in the website**

Open a dialog → **Return to its button** → Carry on in the page

Someone who opens a form with the keyboard needs to land somewhere sensible when it closes.
The website remembers which button opened each dialog and returns there if it is still
visible. If the item beside that button has been removed, it waits for the list to update
before moving to another row.

## What it is responsible for

Keep the button for each dialog separate. When a fact disappears, wait for
Angular to update the list before moving to another row. Cancel pending focus
changes when the person leaves the visit or loses access.

## Main files

[The focus store](dialog-focus.store.ts) keeps one return target and one
pending action. The [tests](dialog-focus.store.spec.ts) check nested forms,
a second removal, access loss and the difference between a browser task and
an animation frame.

## How it connects

Conversation history, provider settings, the Memory panel and the shared assistant picker
use it to choose where the keyboard goes next.

[History](../../src/app/features/record/history/README.md) opens the current
detail in the next browser task. [Provider controls](../../src/app/features/models/providers/elements/README.md)
wait for that same point before finding the next button. The
[shared assistant picker](../../src/app/features/conversations/shared/README.md)
moves focus on the next animation frame when a session enters a waiting state.

The [panel and editor](../../src/app/features/memory/README.md) pass buttons
to the store. The [shared overlay](../../src/app/elements/dialogs/overlay/overlay.ts)
checks that the button is still visible before returning focus.

### Business logic

```mermaid
flowchart TD
  decision{"Is the opening button still visible?"} -->|Yes| yesPath["Return to it"]
  decision -->|No| noPath["Wait for the updated list"]
```

- Each dialog keeps its own return button, so nested forms do not overwrite one another.
- Leaving the visit or losing access cancels any pending focus change.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/dialogs/*.spec.ts'
```
