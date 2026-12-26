# Managing ownership

Owners appoint someone else by member ID or choose to step down. An
appointment keeps the person who made it as an owner. Stepping down is
a separate decision and the organisation must keep at least one owner.

## What it is responsible for

- List the owners and distinguish the person who opened the page.
- Show the proposed appointment or step-down for review.
- Follow an uncertain request by its command ID without sending it again.

## Main files

- [Ownership screen](ownership-screen.component.ts) shows the list and manages keyboard focus.
- [Ownership store](../../../../../state/people/ownership/ownership.store.ts) keeps the draft separate from the pending change.
- [Form](ownership-screen.component.html) shows the current owners and the effect of a change.
- [Labels](ownership-screen-view.ts) show names, owner counts and times in UTC.

## How it connects

The [focus store](../../../../../state/people/dialogs/README.md) keeps the button for
the current review. Cancelling returns there. If a step-down removes the controls,
the screen focuses the owner list heading.

The [directory](../directory/README.md) links to this page. The
[ownership requests](../../../../../state/people/ownership/ownership-api.ts) check
replies using [Protocol](../../../../../../../libs/protocol/people/ownership/README.md).
[Server](../../../../../../server/src/members/README.md) checks that the person
being appointed is active and that an owner will remain after a step-down.

## How to run or test it

Run the [screen tests](ownership-screen.component.spec.ts), [store tests](../../../../../state/people/ownership/ownership.store.spec.ts) and
[request tests](../../../../../state/people/ownership/ownership-api.spec.ts) together
from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='**/ownership-screen.component.spec.ts' --include='../state/people/ownership/*.spec.ts'
```
