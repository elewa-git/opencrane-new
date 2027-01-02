# People directory

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [People and groups](../README.md) › People directory

**Managing people and access**

Open People & groups → **Find a person or group** → Open their details

Most changes to access begin by finding the right person or group. The directory opens on
members, with a separate tab for filtering groups by name or creating one.

## What it is responsible for

The directory shows members first. It loads groups on demand, filters them by
name and checks a proposed group name against the displayed records. After a
create request, the page waits for both the new group and its permissions before
highlighting the result.

While access is being set up, the directory hides earlier members and the
invitation button. It offers **Check access** if the wait ends before the
account is ready. A refusal clears both member and group lists.

## Main files

- `people-screen.component.ts` uses [tab navigation](../../../elements/tabs/README.md)
  to move focus and passes actions to
  [PeopleStore](../../../../../state/people/people.store.ts). Its template includes
  the directory lists and invitation drawer.
- `people-screen.component.spec.ts` checks group creation and recovery.
- `members-screen.spec.ts` checks searches, loading more members and access changes.

## How it connects

Owners and admins select a row to open its details, while the directory store holds their
tab, filter and any pending creation until they leave.

Each screen opens one [directory store](../../../../../state/people/README.md).
It holds the selected tab, group filter and pending creation until the person
leaves. The Members tab creates its own store and stops reading on close.
The [People elements](../elements/README.md) show member and group rows.
A row opens [member details](../members/README.md) or
[group details](../groups/README.md). The [Owners page](../ownership/README.md)
handles changes of ownership separately.

### Business logic

```mermaid
flowchart TD
  decision{"Is the account ready?"} -->|Yes| yesPath["Show the directory"]
  decision -->|No| noPath["Wait or check access"]
```

- A proposed group name is checked against the displayed records.
- A new group is highlighted only when both the group and its permissions have arrived.
- While access is being set up, earlier members and the invitation button are hidden. Check
  access appears if the wait ends too soon.

<details>
<summary>Technical details</summary>

Open `/org/people` to find a person. Open `/org/people?tab=groups` to return
directly to the group list.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/people/directory/*.spec.ts' \
  --include='../state/people/people.store.spec.ts'
```
