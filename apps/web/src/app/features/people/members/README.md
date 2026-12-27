# Member details

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [People and groups](../README.md) › Member details

**Managing a person's membership**

Find the person in the directory → **Review their role and access** → Confirm a role change or removal

Before changing someone's role or removing them, an administrator needs to see what that
person can use today. This page shows their details and explains the consequences of each
change.

## What it is responsible for

- Show grants as labelled cards on phones. A restricted view shows only the name
  and role and skips the access request.
- Keep separate times for member and access reads. A temporary failure leaves
  earlier details visible. A missing member or lost access clears the whole page.
- Review changes between Member and Admin. Prevent a second role change or
  removal while the first command is unresolved.
- Warn that removal cannot be undone. Show lost access, affected personal
  [computers](../../../../../../../GLOSSARY.md#computer), shared work needing a
  decision and retained history.

## Main files

`member-detail-screen.component.ts` displays one person's details. It passes
actions to the [member store](../../../../../state/people/members/member-detail.store.ts)
and focuses the notice if access ends. Each dialog has its own
[return button](../../../../../state/people/dialogs/README.md) so closing a departure
review cannot move focus to the role action.
The [screen tests](test/README.md) cover reads and the two changes.

## How it connects

Administrators open it from the directory, while owners who want to step down use the
separate ownership page.

[Page selection](../../../README.md) supplies the member ID from
`/org/people/members/<id>`. Each visit creates one store and cancels its
outstanding reads on leaving the page. [Member requests](../../../../../state/people/members/members-api.ts)
read the latest details and submit the version reviewed. A status check uses
the original command ID if a reply is lost. Owners use the separate
[ownership page](../ownership/README.md) to step down.

### Business logic

```mermaid
flowchart TD
  decision{"Can this account read full details?"} -->|Yes| yesPath["Show role and access"]
  decision -->|No| noPath["Show name and role only"]
```

- Removal cannot be undone, so the review shows lost access, affected personal computers,
  shared work needing a decision and retained history.
- A second role change or removal must wait until the first is resolved.
- A temporary failure keeps earlier details visible, while lost access or a missing member
  clears the page.

<details>
<summary>Technical details</summary>

Open a name in the [directory](../directory/README.md) to see the person's role
and the information this account can read.

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/people/members/test/*.spec.ts' \
  --include='../state/people/members/member-detail.store.spec.ts'
```
