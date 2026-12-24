# Memory dialog focus

Return a person to the control they used to open a dialog.

## What it is responsible for

Keep the button for each dialog separate. When a fact disappears, wait for
Angular to update the list before moving to another row. Cancel pending focus
changes when the person leaves the visit or loses access.

## Main files

[The focus store](memory-focus.store.ts) keeps one return target and one
pending action. [The tests](memory-focus.store.spec.ts) cover nested forms,
a second removal and access loss.

## How it connects

The [panel and editor](../../../src/app/features/memory/README.md) pass buttons
to the store. The [shared overlay](../../../src/app/elements/dialogs/overlay/overlay.ts)
checks that the button is still visible before returning focus.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/memory/focus/*.spec.ts'
```
