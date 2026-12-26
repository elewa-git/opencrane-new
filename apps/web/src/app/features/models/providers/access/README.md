# Edit model access

Choose the people, groups and assistants that may use a model.

## What it is responsible for

Show a saved grant until a removal is confirmed. Keep an unconfirmed command available for
another check without submitting it twice.

## Main files

The [editor](model-access-editor.component.ts) links [selection and
confirmation](model-access-editor.component.html) to the selected model.

## How it connects

The [access store](../../../../../../state/models/providers/access/README.md) reads grants
and checks the result. The [table](../table/README.md) and [setup panel](setup/README.md)
open the same editor.

## How to run or test it

Run the [access tests](model-access-editor.component.spec.ts) with the [provider
suite](../README.md#how-to-run-or-test-it).
