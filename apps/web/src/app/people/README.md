# Invitations, shared assistants and ownership

These pages let people accept an invitation, create a shared assistant or
manage ownership. The [directory](../features/people/README.md) links to
the group and ownership pages. An invitation link opens the join page.

## What it is responsible for

- Let people sign in again if a session is too old to accept an invitation.
  Keep the same request when retrying after a lost reply.
- Create a shared assistant for a local group or one managed by the company
  sign-in service. The person chooses model and tool permissions and a fixed
  paying group. Group membership does not grant desktop access.
- List owners and let an owner appoint an active successor by member ID.
  Appointment keeps the current owner. Stepping down is separate, and the
  server prevents removal of the last owner.

## Main files

| File | What it does |
| --- | --- |
| `shared-assistant-admin.*` | Create a group's shared assistant. |
| `invitation-join.*` | Accept an invitation using the signed-in account. |
| `ownership-*.ts`, `ownership-screen.html`, `ownership-screen.css` | Review ownership changes and follow their saved results. |

## How it connects

[Organisation navigation](../organisation/README.md) supplies the menu and
[shared controls](../ui/README.md) supply review dialogs. [Group requests](../../../state/people/README.md) read
the available owner and payer groups. The
[invitation drawer](../features/people/elements/README.md) creates a link to
the join page. [Chat](../chat/README.md) lets members start private sessions
with a shared assistant. [Server](../../../../server/README.md) checks roles
and records each change.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/people/*.spec.ts'
```
