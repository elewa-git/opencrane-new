# Directory group list

Show the groups selected by the directory filter.

## What it is responsible for

Identify a new group and show which assistants belong to each group. Leave group creation
and pending commands with the directory.

## Main files

The [list](groups-list.component.ts) formats assistant names. Its
[template](groups-list.component.html) shows membership and links to details.

## How it connects

The [directory](../../directory/README.md) supplies group rows. The [group
page](../../groups/README.md) reviews membership changes.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). The [directory
tests](../../directory/people-screen.component.spec.ts) include group creation and the
resulting list.
