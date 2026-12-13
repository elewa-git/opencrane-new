# People and groups

This folder shows People & groups and its member, group and owner pages. Owners and admins can manage membership, review access, create shared assistants and check the outcome of changes.

## What it is responsible for

- Searches and pages through current members, lists groups and creates local groups.
  While the server sets up the signed-in person's access, the page clears earlier
  member rows and hides **Invite people**. It reads again for a few seconds and
  offers **Check access** if access is still being set up. Ordinary temporary failures
  keep earlier rows. Access refusals clear both lists.
- Shows a member's role, groups, assistant and granted access. Phone layouts use labelled cards. Restricted readers see only the permitted name and role.
- Changes Member and Admin roles, and reviews departures before removal. The review
  says removal cannot be undone. It names lost access, affected personal
  [computers](../../../../../GLOSSARY.md#computer), shared work needing a decision and
  retained history. Pending role and removal requests cannot overlap.
- Adds active members to local groups and reviews removals. Changes wait for both saved data and permissions to catch up. Groups managed by a company sign-in service keep their membership controls separate.
- Creates a group's shared assistant with selected model and tool permissions and a fixed paying group, whose budget pays for it. Group membership does not grant desktop access.
- Creates email invitation links with a personal assistant and shows when they expire.
  The assistant is created when the person joins. A person can sign in
  again if their session is old and retry acceptance if the reply is lost.
  The operator sends the link and the Invitations list is unavailable.
- Lists owners and lets an owner appoint an active successor by member ID or step down. Appointment keeps the current owner; stepping down is separate. The server prevents removal of the last owner.

A missing member clears the whole detail page, as does lost access. A temporary
refresh failure keeps earlier details visible. Member details and access details
have separate load times, so a successful member read cannot make older permissions
look newly checked.

An invitation whose save reply is lost keeps its original request for a status check
before showing a link. A shared assistant can belong to a group managed by the company
sign-in service as well as a local group.

## Main files

| File | What it does |
| --- | --- |
| `people-screen.*`, `members-list.*`, `groups-list.*` | Draw the directory, tabs and group creation. |
| `member-detail-screen.*`, `members-api.ts` | Show access, role changes and departure review and outcomes. |
| `group-detail*`, `group-add-panel.*`, `groups-api.ts`, `member-search-api.ts`, `group-wording.ts` | Show group details and handle membership changes and member search. |
| `invite-panel.*`, `shared-assistant-admin.*` | Create invitation links and shared assistants. |
| `invitation-join.*` | Accept an invitation using the signed-in account. |
| `ownership-*.ts`, `ownership-screen.html`, `ownership-screen.css` | Review ownership changes and follow their saved results. |

## How it connects

```mermaid
flowchart LR
  web["Website"] --> organisation["Organisation navigation"]
  web --> people["People & groups"]
  web --> chat["Chat"]
  organisation -->|opens| people
  people -->|reads member details| server["Server"]
```

[Organisation](../organisation/README.md) supplies navigation and [shared controls](../ui/README.md)
supply review dialogs. [Chat](../chat/README.md) lets members start private sessions with a shared assistant.
[The server](../../../../server/README.md) checks roles and records every change.
Unconfirmed changes keep their original references; protected details clear when access ends.

Browse [all website pages and shared controls](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/people/*.spec.ts'
```
