# Invitation requests

A manager can check an address, send an invitation and find out what happened
if the reply was lost.

## What it is responsible for

Check the caller's session, organisation and browser origin before accepting
a change. A valid command may wait for a newly admitted owner to become
visible. Status reads skip this wait.

## Main files

- [Address check](invitation-email.ts) verifies that the caller can invite.
  The recipient confirms the address when they accept the invitation.
- [Commands and receipts](invitation-routes.ts) handle new invitations,
  renewals and the two receipt routes.
- [Invitation attempts](invitation.types.ts) identify the caller and checked
  request used to record a refusal.

## How it connects

[Member replies](../shared/README.md) send refusal and availability statuses to the browser.

[Server](../../server.ts) registers the routes. [People](../../../../../libs/people/main/src/membership/invitations/README.md)
identifies the inviter and records the outcome in the event store.
[Protocol](../../../../../libs/protocol/people/members/README.md) checks
the form and reply fields shared with Web.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/`.
