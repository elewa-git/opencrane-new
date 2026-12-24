# Correcting a fact

Show the text and revision of a fact the member may correct in personal Memory.

## What it is responsible for

Keep the form visible above a phone keyboard. Show whether a save is
pending, refused or accepted. Keep Edit and Forget disabled until a
confirmed correction appears in the fact details.

## Main files

The [component](memory-edit.component.ts) passes the selected fact to its
store. The [form](memory-edit.component.html) shows the reviewed revision
and the text the person is about to submit. The [styles](memory-edit.component.css)
keep actions together on a small screen.

## How it connects

The [panel](../README.md) supplies the current access decision.
The [editor store](../../../../../state/memory/edit/README.md) checks the
receipt and asks for a fresh detail. The [focus store](../../../../../state/memory/focus/README.md)
remembers the Edit button while the form is open.

## How to run or test it

Run the [editor tests](memory-panel-edit.component.spec.ts) from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/memory/edit/*.spec.ts'
```
