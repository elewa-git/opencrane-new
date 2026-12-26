# Group membership details

Show who belongs to a group and the access that goes with it.

## What it is responsible for

Offer removal only for local membership when the parent allows it. Pass the selected
person and the opening button to the parent for review.

## Main files

The [detail control](group-detail.component.ts) sorts names. Its
[template](group-detail.component.html) explains the source of each membership.

The [removal request](group-detail.types.ts) identifies the selected member and
the button to focus when the review closes.

## How it connects

The [group page](../../groups/README.md) verifies the change. The [add
panel](../add-member/README.md) finds people outside this group.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). The [group
tests](../../groups/group-detail-screen.component.spec.ts) follow review and cancellation.
