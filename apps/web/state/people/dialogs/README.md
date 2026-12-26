# Returning to a People action

Remember the button that opened a review so a keyboard user can continue there.

## What it is responsible for

Each dialog has its own target. A refused action keeps the last permitted target.
Closing the page releases it. A command or saved reply never contains this element.

## Main files

[DialogFocusStore](dialog-focus.store.ts) exposes the current target as a read-only
signal. [Its tests](dialog-focus.store.spec.ts) check isolated targets and refusals.

## How it connects

The [People screen](../../../src/app/features/people/README.md) passes the result of
opening a review to the focus store. The [overlay](../../../src/app/elements/dialogs/README.md)
moves focus or finds a fallback if the button is no longer available.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). The
[keyboard checks](../../../src/app/features/people/test/README.md) verify the dialog
title receives focus and Escape returns to the opening control.
