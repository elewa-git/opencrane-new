# Group membership details

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [People and groups](../../README.md) › [People lists and forms](../README.md) › Group membership details

**Managing groups**

Open a group → **See who belongs and why** → Review a removal

Belonging to a group can give someone access to shared resources. This view shows who is in
the group, where each membership comes from and what access goes with it.

## What it is responsible for

Offer removal only for local membership when the parent allows it. Pass the selected
person and the opening button to the parent for review.

## Main files

The [detail control](group-detail.component.ts) sorts names. Its
[template](group-detail.component.html) explains the source of each membership.

The [removal request](group-detail.types.ts) identifies the selected member and
the button to focus when the review closes.

## How it connects

The group page receives the selected person for review and verifies any change.

The [group page](../../groups/README.md) verifies the change. The [add
panel](../add-member/README.md) finds people outside this group.

### Business logic

```mermaid
flowchart TD
  decision{"Local and removal allowed?"} -->|Yes| yesPath["Offer removal"]
  decision -->|No| noPath["Show membership only"]
```

- Removal is offered only for local membership, and only when the parent page allows it.
- Closing the review returns focus to the button that opened it.

## How to run or test it

Run the [People screen tests](../README.md#how-to-run-or-test-it). The [group
tests](../../groups/group-detail-screen.component.spec.ts) follow review and cancellation.
