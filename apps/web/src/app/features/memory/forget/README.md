# Reviewing a removal

Let a person confirm the removal of one of their own saved facts without
repeating the private text in the dialog.

## What it is responsible for

Explain what will disappear. Show whether cleanup is pending or complete.
Keep a way to check the original request when its outcome is uncertain.

## Main files

The [component](memory-forget.component.ts) sends actions from the
[dialog](memory-forget.component.html) to the store. The
[review target](memory-forget.types.ts) remembers where the keyboard focus
should return if the person cancels.

## How it connects

The [panel](../README.md) supplies the selected revision. The
[Forget store](../../../../../state/memory/forget/README.md) checks the
result before the panel removes a row. The [shared dialog](../../../elements/dialogs/README.md)
returns focus when it closes.

## How to run or test it

Run the [review tests](memory-panel-forget.component.spec.ts) from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/memory/forget/*.spec.ts'
```
