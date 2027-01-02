# People dialog checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website and browser tests](../README.md) › People dialog checks

**Checking the website**

Open a People review → **Cancel it with Escape** → Check where focus returns

Someone using a keyboard needs to keep their place when a review opens and closes. These
checks cover member, group and ownership reviews. A failure can mean that focus missed the
review title on opening or did not return to the original button after Escape.

## What it is responsible for

Check that a review opens on its title and that Escape returns focus to the
button that opened it. Only the test supplies a visible button rectangle.

## Main files

[dialog-focus.ts](dialog-focus.ts) opens a review and checks where focus goes
before and after cancellation.

## How it connects

The People tests supply a mounted screen and button, then use this shared check for actions
that open a review. The test itself supplies the button's visible area.

The [People tests](../../src/app/features/people/test/README.md) supply a mounted
screen and the button. [Fixture elements](../support/fixture-element.ts) locate
the browser elements. The application never imports these helpers.

## How to run or test it

Run the [People screen tests](../../src/app/features/people/README.md#how-to-run-or-test-it)
to check each action that opens a review.
