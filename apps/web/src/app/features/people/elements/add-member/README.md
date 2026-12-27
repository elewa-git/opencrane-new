# Finding a group member

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [People and groups](../../README.md) › [People lists and forms](../README.md) › Finding a group member

**Adding someone to a group**

Open the group's add panel → **Search for the person** → Submit the membership change

A group administrator needs to find the right colleague before adding them. This panel
searches for people while it is open and passes the chosen person to the group page.

## What it is responsible for

Exclude current members from the available actions. Pass the chosen person to the group
screen and report lost access even when a later search has finished.

## Main files

The [panel](group-add-panel.component.ts) shows the
[results](group-add-panel.component.html). The [stylesheet](group-add-panel.component.css)
also lays out controls on the group page.

## How it connects

The group page receives the selection and decides whether to submit a membership change.

The [search store](../../../../../../state/people/groups/group-search.store.ts) waits for
typing to pause. The [group page](../../groups/README.md) decides whether to submit a
membership change.

### Business logic

```mermaid
flowchart TD
  decision{"Already in the group?"} -->|Yes| yesPath["Offer no add action"]
  decision -->|No| noPath["Allow selection"]
```

- Current members are excluded from the available actions.
- Lost access is reported even when a later search has finished.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). The [panel
tests](group-add-panel.component.spec.ts) exercise search and selection.
