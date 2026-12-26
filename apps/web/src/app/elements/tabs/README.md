# Keyboard navigation for tabs

Find the next tab without changing focus or reading page state.

## What it is responsible for

Wrap left and right arrow keys at the ends of a list. Home and End go to the
first and last tab. Leave other keys to the focused control.

## Main files

[nextTabIndex](next-tab.ts) returns the new position or a negative number for
an unrelated key.

## How it connects

The [directory](../../features/people/directory/README.md) and
[integration register](../../features/tools/integrations/README.md) supply the current
position. Each page selects the returned tab and gives it keyboard focus.

## How to run or test it

The [keyboard tests](next-tab.spec.ts) check both directions, Home, End and Tab.
Run the [directory tests](../../features/people/directory/README.md#how-to-run-or-test-it)
and [register tests](../../features/tools/integrations/integration-register.component.spec.ts)
to check that selection and focus stay together.
