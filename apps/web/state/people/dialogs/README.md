# Returning to a People action

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [People state and requests](../README.md) › Returning to a People action

**Managing people and access**

Press a review button → **Remember that button** → Return after closing

Someone using a keyboard can lose their place when a review dialog closes. This part
remembers which button opened it, so they can carry on from the same spot.

## What it is responsible for

Each dialog has its own target. A refused action keeps the last permitted target.
Closing the page releases it. A command or saved reply never contains this element.

## Main files

[DialogFocusStore](dialog-focus.store.ts) exposes the current target as a read-only
signal. [Its tests](dialog-focus.store.spec.ts) check isolated targets and refusals.

## How it connects

The People screen records the button, then the overlay returns focus there or finds a
fallback if it has gone.

The [People screen](../../../src/app/features/people/README.md) passes the result of
opening a review to the focus store. The [overlay](../../../src/app/elements/dialogs/README.md)
moves focus or finds a fallback if the button is no longer available.

### Business logic

- A refused action keeps the last permitted button.
- Closing the page releases the remembered button, which is never included in a saved
  request.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). The
[keyboard checks](../../../src/app/features/people/test/README.md) verify the dialog
title receives focus and Escape returns to the opening control.
