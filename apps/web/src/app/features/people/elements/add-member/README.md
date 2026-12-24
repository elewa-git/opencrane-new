# Finding a group member

Search for people while the group administrator has the add panel open.

## What it is responsible for

Exclude current members from the available actions. Pass the chosen person to the group
screen and report lost access even when a later search has finished.

## Main files

The [panel](group-add-panel.component.ts) shows the
[results](group-add-panel.component.html). The [stylesheet](group-add-panel.component.css)
also lays out controls on the group page.

## How it connects

The [search store](../../../../../../state/people/groups/group-search.store.ts) waits for
typing to pause. The [group page](../../groups/README.md) decides whether to submit a
membership change.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). The [panel
tests](group-add-panel.component.spec.ts) exercise search and selection.
