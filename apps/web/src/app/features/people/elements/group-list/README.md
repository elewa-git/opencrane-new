# Directory group list

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [People and groups](../../README.md) › [People lists and forms](../README.md) › Directory group list

**Managing groups**

Filter the directory → **Scan the matching groups** → Open a group's details

Someone looking for a team can use this list to see the matching groups and the assistants
that belong to each one. A newly created group is identified so it is easy to spot.

## What it is responsible for

Identify a new group and show which assistants belong to each group. Leave group creation
and pending commands with the directory.

## Main files

The [list](groups-list.component.ts) formats assistant names. Its
[template](groups-list.component.html) shows membership and links to details.

## How it connects

The directory supplies the rows, and each row links to the group page where membership
changes are reviewed.

The [directory](../../directory/README.md) supplies group rows. The [group
page](../../groups/README.md) reviews membership changes.

### Business logic

- This list only displays groups. Creating a group and following pending commands remain
  with the directory.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). The [directory
tests](../../directory/people-screen.component.spec.ts) include group creation and the
resulting list.
