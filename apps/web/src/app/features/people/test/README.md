# Keyboard checks for People

Check the keyboard behaviour shared by the People screens.

## What it is responsible for

Open a review without focusing its button first. Check that the title gets focus and
that cancelling with Escape returns to that exact button.

## Main files

[Dialog focus](../../../../../test/people/dialog-focus.ts) supplies a visible button rectangle because the test
browser does no layout. The [member tests](member-focus.spec.ts) cover role and
departure reviews and the invitation drawer. Group and owner screens use the same keyboard check.

## How it connects

The [dialog controls](../../../elements/dialogs/README.md) handle the browser's cancel
event. The screen supplies a button only for an action the store permits.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). They cover invitations,
group membership, member roles, departures, appointments and step-downs.
