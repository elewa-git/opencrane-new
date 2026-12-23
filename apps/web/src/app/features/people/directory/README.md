# People directory

Open `/org/people` to find a person. Open `/org/people?tab=groups` to return
directly to the group list.

## What it is responsible for

The directory shows members first. It loads groups on demand, filters them by
name and checks a proposed group name against the displayed records. After a
create request, the page waits for both the new group and its permissions before
highlighting the result.

While access is being set up, the directory hides earlier members and the
invitation button. It offers **Check access** if the wait ends before the
account is ready. A refusal clears both member and group lists.

## Main files

- `people-screen.component.ts` selects tabs and follows a new group request.
  Its template includes the directory lists and invitation drawer.
- `people-screen.component.spec.ts` checks group creation and recovery.
- `members-screen.spec.ts` checks searches, loading more members and access changes.

## How it connects

The [People elements](../elements/README.md) show member and group rows.
A row opens [member details](../members/README.md) or
[group details](../groups/README.md). The [Owners page](../../../people/README.md)
handles changes of ownership separately.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/people/directory/*.spec.ts'
```
