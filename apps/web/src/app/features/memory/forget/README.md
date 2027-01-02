# Reviewing a removal

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Memory](../README.md) › Reviewing a removal

**Managing what an assistant remembers**

Select your own fact → **Confirm its removal** → Check cleanup status

Removing a saved fact deserves a moment's review. This dialog explains what will disappear
and asks for confirmation, without repeating the private text on screen.

## What it is responsible for

Explain what will disappear. Show whether cleanup is pending or complete.
Keep a way to check the original request when its outcome is uncertain.

## Main files

The [component](memory-forget.component.ts) sends actions from the
[dialog](memory-forget.component.html) to the store. The
[review target](memory-forget.types.ts) remembers where the keyboard focus
should return if the person cancels.

## How it connects

The Memory panel supplies the selected revision and removes the row only after the result
has been checked.

The [panel](../README.md) supplies the selected revision. The
[Forget store](../../../../../state/memory/forget/README.md) checks the
result before the panel removes a row. The [shared dialog](../../../elements/dialogs/README.md)
returns focus when it closes.

### Business logic

```mermaid
flowchart TD
  decision{"Is the outcome uncertain?"} -->|Yes| yesPath["Offer to check original request"]
  decision -->|No| noPath["Show the checked result"]
```

- People can remove only their own saved facts here.
- Once the removal result has been checked, the dialog shows whether cleanup is pending or
  complete.
- If the outcome is uncertain, the person can check the original request.
- Removing a saved fact does not delete messages from the chat.
- Cancelling returns keyboard focus to where the person was.

## How to run or test it

Run the [review tests](memory-panel-forget.component.spec.ts) from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/memory/forget/*.spec.ts'
```
