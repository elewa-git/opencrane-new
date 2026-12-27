# Keyboard navigation for tabs

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Shared controls](../README.md) › Keyboard navigation for tabs

**Browsing tabs by keyboard**

Focus a tab → **Press an arrow key** → See the next tab selected

Someone browsing the people directory by keyboard expects the arrow keys to move between
tabs. This helper works out which tab comes next. It leaves the page to make the change.

## What it is responsible for

Wrap left and right arrow keys at the ends of a list. Home and End go to the
first and last tab. Leave other keys to the focused control.

## Main files

[nextTabIndex](next-tab.ts) returns the new position or a negative number for
an unrelated key.

## How it connects

The directory and integration register supply the current position, then select the returned
tab and give it keyboard focus.

The [directory](../../features/people/directory/README.md) and
[integration register](../../features/tools/integrations/README.md) supply the current
position. Each page selects the returned tab and gives it keyboard focus.

### Business logic

```mermaid
flowchart TD
  decision{"Is it a tab navigation key?"} -->|Yes| yesPath["Return the new position"]
  decision -->|No| noPath["Leave the key alone"]
```

- Left and right arrows wrap round at the ends of the list.
- Home goes to the first tab and End goes to the last.
- Other keys are left to the focused control.

<details>
<summary>Technical details</summary>

Find the next tab without changing focus or reading page state.

</details>

## How to run or test it

The [keyboard tests](next-tab.spec.ts) check both directions, Home, End and Tab.
Run the [directory tests](../../features/people/directory/README.md#how-to-run-or-test-it)
and [register tests](../../features/tools/integrations/integration-register.component.spec.ts)
to check that selection and focus stay together.
