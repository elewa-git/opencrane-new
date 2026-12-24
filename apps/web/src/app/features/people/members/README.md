# Member details

Open a name in the [directory](../directory/README.md) to see the person's role
and the information this account can read.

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

[Page selection](../../../README.md) supplies the member ID from
`/org/people/members/<id>`. Each visit creates one store and cancels its
outstanding reads on leaving the page. [Member requests](../../../../../state/people/members/members-api.ts)
read the latest details and submit the version reviewed. A status check uses
the original command ID if a reply is lost. Owners use the separate
[ownership page](../ownership/README.md) to step down.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/people/members/test/*.spec.ts' \
  --include='../state/people/members/member-detail.store.spec.ts'
```
