# Keyboard checks for People

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [People and groups](../README.md) › Keyboard checks for People

**Checking keyboard use in People**

Open a review from its button → **Cancel the review with Escape** → Return to the same button

Someone using a keyboard needs to know where they are when a review opens and closes. These
checks confirm that focus moves to the review's title and then back to the button that
opened it. A failure would mean a keyboard user could lose their place while managing
people.

## What it is responsible for

Open a review without focusing its button first. Check that the title gets focus and
that cancelling with Escape returns to that exact button.

## Main files

[Dialog focus](../../../../../test/people/dialog-focus.ts) supplies a visible button rectangle because the test
browser does no layout. The [member tests](member-focus.spec.ts) cover role and
departure reviews and the invitation drawer. Group and owner screens use the same keyboard check.

## How it connects

The member tests use this check for role changes, removals and the invitation drawer, and
the group and ownership screens use the same check.

The [dialog controls](../../../elements/dialogs/README.md) handle the browser's cancel
event. The screen supplies a button only for an action the store permits.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). They cover invitations,
group membership, member roles, departures, appointments and step-downs.
