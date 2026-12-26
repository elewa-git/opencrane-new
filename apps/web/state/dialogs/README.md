# Dialog focus

Return a person to the control they used to open a dialog.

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

[History](../../src/app/features/record/history/README.md) opens the current
detail in the next browser task. [Provider controls](../../src/app/features/models/providers/elements/README.md)
wait for that same point before finding the next button. The
[shared assistant picker](../../src/app/features/conversations/shared/README.md)
moves focus on the next animation frame when a session enters a waiting state.

The [panel and editor](../../src/app/features/memory/README.md) pass buttons
to the store. The [shared overlay](../../src/app/elements/dialogs/overlay/overlay.ts)
checks that the button is still visible before returning focus.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/dialogs/*.spec.ts'
```
