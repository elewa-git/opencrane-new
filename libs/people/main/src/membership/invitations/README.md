# Invitations

An administrator invites a colleague by email. The colleague signs in and
accepts the latest invitation to join the organisation.

## What it is responsible for

Check who may invite, whether the link is still valid and whether the signed-in
account matches the invitation. Recover a saved result if a response was lost.

## Main files

- [invitation-access.ts](invitation-access.ts) looks up the inviter and checks whether
  a recent first owner is still waiting for permission. It also defines the settings
  shared by the email check and the invitation routes.
- [invitations.ts](invitations.ts) checks administrator access and saves invitations
  and renewals. The original caller can check progress.
- [join.ts](join.ts) checks the invitation, account and inviter before saving a join.

## How it connects

[Server](../../../../../../apps/server/src/members/invitations/invitation-routes.ts) checks
the browser session. [The join route](../../../../../../apps/server/src/members/routes.ts)
passes the verified account to People. People checks the original events
through Event Store and uses the member table to find possible matches.
It refuses a join if the inviter has lost permission or a newer invitation
has replaced the link.

## How to run or test it

Use the [local test services](../../../README.robot.md#checks) and run from
the repository root. The [join tests](../../../../../../apps/server/test/people/invitations/member-joined.test.ts)
cover retries after a lost response.

```sh
nice -n 10 npx vitest run apps/server/test/people/invitations/invitations.test.ts apps/server/test/people/invitations/member-joined.test.ts
nice -n 10 npx vitest run apps/server/test/people/invitations/invitation-access.test.ts
```
