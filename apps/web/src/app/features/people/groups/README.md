# Group details

Open a group from the [directory](../directory/README.md) to see who belongs
to it and which permissions it supplies.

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

The [focus store](../../../../../state/people/dialogs/README.md) remembers the selected
member's button. If a refresh removes the button, the screen can focus the group heading.

[People elements](../elements/README.md) show the members and send the selected
person to the screen. [Group requests](../../../../../state/people/groups/requests/groups-api.ts) check when
both membership and permissions are current. A failed refresh after confirmation
can be tried again without resubmitting the change. The
[shared assistant page](../shared-assistants/README.md) uses the same group ID.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/people/groups/*.spec.ts' \
  --include='src/app/features/people/elements/add-member/group-add-panel.component.spec.ts' \
  --include='../state/people/groups/group-detail.store.spec.ts'
```
