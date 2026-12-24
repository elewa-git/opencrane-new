# People dialog checks

Use the same keyboard interaction for member, group and ownership reviews.

## What it is responsible for

Check that a review opens on its title and that Escape returns focus to the
button that opened it. Only the test supplies a visible button rectangle.

## Main files

[dialog-focus.ts](dialog-focus.ts) opens a review and checks where focus goes
before and after cancellation.

## How it connects

The [People tests](../../src/app/features/people/test/README.md) supply a mounted
screen and the button. [Fixture elements](../support/fixture-element.ts) locate
the browser elements. The application never imports these helpers.

## How to run or test it

Run the [People screen tests](../../src/app/features/people/README.md#how-to-run-or-test-it)
to check each action that opens a review.
