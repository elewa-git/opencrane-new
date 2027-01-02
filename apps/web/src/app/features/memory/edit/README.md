# Correcting a fact

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Memory](../README.md) › Correcting a fact

**Managing what an assistant remembers**

Open a saved fact → **Correct its text** → See the updated fact

A saved fact can become wrong, such as an old preference. This form shows the current text
and revision of a fact in personal Memory so that someone who may correct it can review
their change before saving.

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

The Memory panel supplies the access decision, then the editor store checks the save receipt
and asks for the fact's latest details.

The [panel](../README.md) supplies the current access decision.
The [editor store](../../../../../state/memory/edit/README.md) checks the
receipt and asks for a fresh detail. The [focus store](../../../../../state/dialogs/README.md)
remembers the Edit button while the form is open.

### Business logic

```mermaid
flowchart TD
  decision{"Has the confirmed correction appeared?"} -->|Yes| yesPath["Make Edit and Forget available"]
  decision -->|No| noPath["Keep both buttons disabled"]
```

- The form shows whether a save is pending, refused or accepted.
- Edit and Forget stay disabled until the confirmed correction appears in the fact details.

## How to run or test it

Run the [editor tests](memory-panel-edit.component.spec.ts) from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/memory/edit/*.spec.ts'
```
