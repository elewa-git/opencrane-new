# Group details

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [People and groups](../README.md) › Group details

**Managing who belongs to a group**

Find the group in the directory → **Review its members and permissions** → Confirm the updated membership

A group gives its members a shared set of permissions, so adding or removing someone can
change what they are able to do. This page shows who belongs and what the group supplies
before an administrator makes that change.

## What it is responsible for

Add active members to local groups and review the affected permissions before
removing someone. Membership supplied by the company sign-in service stays
under that service's control. While an addition or removal is unresolved, the
screen blocks further changes.

## Main files

`group-detail-screen.component.ts` and its template show one group, the search
panel and the removal review. [GroupDetailStore](../../../../../state/people/groups/group-detail.store.ts)
keeps the original command while a change is pending, including when the reply
is lost. `group-detail-screen.component.spec.ts` exercises
changes, uncertain results and the effect of losing access.

## How it connects

Administrators arrive from the directory, and the shared assistant page uses the same group
when they set up an assistant for it.

The [focus store](../../../../../state/people/dialogs/README.md) remembers the selected
member's button. If a refresh removes the button, the screen can focus the group heading.

[People elements](../elements/README.md) show the members and send the selected
person to the screen. [Group requests](../../../../../state/people/groups/requests/groups-api.ts) check when
both membership and permissions are current. A failed refresh after confirmation
can be tried again without resubmitting the change. The
[shared assistant page](../shared-assistants/README.md) uses the same group ID.

### Business logic

```mermaid
flowchart TD
  decision{"Is the group managed locally?"} -->|Yes| yesPath["Members can be added or removed here"]
  decision -->|No| noPath["The company sign-in service controls membership"]
```

- Only active members can be added to a local group, and a removal shows the affected
  permissions first.
- The company sign-in service keeps control of any membership it supplies.
- An unresolved addition or removal blocks further changes, and a failed refresh after
  confirmation can be retried without resubmitting.

<details>
<summary>Technical details</summary>

Open a group from the [directory](../directory/README.md) to see who belongs
to it and which permissions it supplies.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/people/groups/*.spec.ts' \
  --include='src/app/features/people/elements/add-member/group-add-panel.component.spec.ts' \
  --include='../state/people/groups/group-detail.store.spec.ts'
```
