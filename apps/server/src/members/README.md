# Members

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Members

**Managing people in an organisation**

Owner claims the installation → **Invite and manage people** → Access follows current membership

When someone joins, changes role or leaves, their access needs to change too. This area
looks after invitations, groups, ownership and departures for one OpenCrane installation.
Signing in alone does not make someone a member.

## What it is responsible for

- Lets the first owner claim a new installation with a one-time code.
- Prepares, saves and renews invitations, then checks the signed-in person accepting them.
- Lists member details and management choices appropriate to the reader's role.
- Creates groups, changes group membership and records ownership requests and confirmations.
- Reviews a person's access and departure effects without exposing private content.
- Saves reviewed removals and reports whether permission cleanup is applying, complete or unknown.
- Supplies the shared member check used by chat, approvals, files and other requests.

An operator uses the [one-time command](../bootstrap-token.ts) to print a claim code. The first person signs in, enters it on the claim page and becomes the owner after the server checks it. [Signing in](../auth/README.md) alone does not make someone a member.

[Group commands](../../../../libs/protocol/people/groups/README.md) check the request
body and take the target of a membership change from the path.
The group, role and ownership routes use [People's membership settings](../../../../libs/people/main/src/membership/groups/options.ts).
The [invitation routes](invitations/README.md) share [the inviter lookup](../../../../libs/people/main/src/membership/invitations/invitation-access.ts).
They also need the database when showing the full progress of a saved invitation.

An admin checks an invitation email without looking the person up in the sign-in service. The person is confirmed on acceptance, after a recent sign-in with a verified email and while the inviter remains an owner or admin. Acceptance records the signed-in account and whether a personal assistant was requested. Member tables help find accounts, but saved changes confirm them, including changes not yet copied into tables. Concurrent invitations cannot admit the same account twice. Renewing an invitation during acceptance makes the old invitation unusable, including its earlier role.

A lost invitation reply can be checked by its original caller; another admin cannot read that command's confirmation. Refusal records keep a fixed-length hash of the request id. Organisation replies tell browsers and caches not to save private information.

Owners and admins receive the [member directory](directory/README.md), including emails and current management choices. Ordinary members receive only a small header for one person. After an invitation is accepted or the first owner claims the installation, reads can tell
the website that access is still being set up. This includes the short wait when
the worker saves the first owner's ownership change and OpenFGA is still applying it.
The server checks saved membership changes
so a removed member ID or two active IDs for one account cannot grant access. Active non-owner targets can have their role changed or be removed, including the caller; owners use ownership requests instead. An appointment remains pending until the successor confirms. Competing appointments stay applying until permissions catch up. Group and ownership reads load history before checking current access: removal during a slow read prevents the reply, while unrelated chat activity does not interrupt it. The website exposes these settings in People & groups.

Access reviews use an index of saved grants, groups and assistants. They include Memory read and write grants and check them with the permissions service, just like tool grants. They check new indexed history without rereading for unrelated read acknowledgements. Removed access stays incomplete until permission confirmations arrive. Reviews stop above 100 groups or 500 distinct people, and remain incomplete after an upgrade until the index has been rebuilt. Private retained history appears only as counts and dates. A complete review permits removal. Other people can keep posting messages while departure cleanup proceeds; a lost removal reply can be recovered from saved changes.

The shared guard checks the session, configured organisation, installation, current membership and conversation access. Writes must come from this website. It sets replies to prevent browser caching. Account finds its member ID from the signed-in session
before loading facts, then checks membership before sending them. It does not read an entire conversation or start the short write access check. Commands load history first, then check only the small records that decide access. Live connections keep checking membership; saved removals take effect before the permissions service catches up.

## Main files

| File | What it does |
| --- | --- |
| [routes.ts](routes.ts), [guard.ts](guard.ts) | Read the [session](../../../../libs/auth/main/src/request-session.ts), check the origin and pass it to [Conversations](../../../../libs/conversations/main/src/participation/member-session.ts). |
| [bootstrap.ts](bootstrap.ts), [join.ts](../../../../libs/people/main/src/membership/invitations/join.ts) | Claim an installation and confirm invitation acceptance against saved accounts. |
| [invitation-email.ts](invitations/invitation-email.ts), [invitation-routes.ts](invitations/invitation-routes.ts), [Invitation rules](../../../../libs/people/main/src/membership/invitations/README.md) | Check invitation input and save invitations, renewals and refusals. |
| [read-routes.ts](directory/read-routes.ts), [read-counts.ts](../../../../libs/people/main/src/membership/inventory/read-counts.ts), [read-failure.ts](directory/read-failure.ts) | Return member details and counts. Classify failures for Account and member reads without logging private data. |
| [Group changes](../../../../libs/people/main/src/membership/groups/README.md), [group-routes.ts](group-routes.ts) | Manage groups and their saved changes. |
| [Ownership commands](../../../../libs/people/main/src/membership/ownership/commands.ts), [ownership-routes.ts](ownership-routes.ts), [roles.ts](../../../../libs/people/main/src/membership/roles.ts), [role-routes.ts](directory/role-routes.ts) | Handle ownership, Member/Admin roles and removal requests. |
| [Member inventory](../../../../libs/people/main/src/membership/inventory/README.md), [inventory-routes.ts](directory/inventory-routes.ts), [removal.ts](../../../../libs/people/main/src/membership/removal.ts) | Review access, retained history and departure cleanup. |

[Member requests and replies](shared/README.md) limit request sizes and send
consistent replies when a request fails.

## How it connects

Chat, files, approvals and other requests use the shared member check before letting a
person continue.

```mermaid
flowchart LR
  server["Server"] --> members["Members"]
  server --> auth["Sign-in"]
  server --> chat["Chat"]
  auth -->|confirms the account| members
  members -->|checks membership| chat
  members -.-> people["libs/people<br/>accounts, IDs and refusals"]
  members -->|checks current permission| permissions["OpenFGA"]
```

The [server](../../README.md) registers these requests. [Auth](../auth/README.md) checks identity; [permissions](../../../../libs/authz/README.md) checks what a member may do. [Background workers](../../../ops/README.md) apply saved membership changes to permissions and read tables. [Assistants](../assistants/README.md), [chat](../chat/README.md) and [onboarding](../onboarding/README.md) use membership and group checks. The server's [realtime helper](../realtime/realtime.ts) sends member updates to authorised live connections.

The [People library](../../../../libs/people/README.md) checks who can invite or join,
matches accounts to members and saves the outcome. It also supplies the chat ID check and the error
that routes recognise when a member request is refused.

Browse [all server entry points and request handlers](../README.md).

### Business logic

- The first owner claims a new installation with a one-time code.
- An invited person needs a recent sign-in with a verified email, and the inviter must still
  be an owner or admin.
- An ownership appointment waits until the successor confirms it.
- Removal needs a complete access review, and saved removals take effect while permission
  clean-up continues.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/people/members/member-roles.test.ts
```
