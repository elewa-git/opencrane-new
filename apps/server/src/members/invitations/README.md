# Invitation requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Members](../README.md) › Invitation requests

**Joining an organisation**

Manager enters an address → **Send or renew invitation** → Recipient confirms and joins

New colleagues join through an invitation from someone allowed to manage members. This step
checks that person, saves the invitation and lets them find out what happened if the reply
was lost.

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

The website sends the form here, then People identifies the inviter and records the outcome.

[Member replies](../shared/README.md) send refusal and availability statuses to the browser.

[Server](../../server.ts) registers the routes. [People](../../../../../libs/people/main/src/membership/invitations/README.md)
identifies the inviter and records the outcome in the event store.
[Protocol](../../../../../libs/protocol/people/members/README.md) checks
the form and reply fields shared with Web.

### Business logic

- Checking an address confirms that the caller can invite, and the recipient confirms the
  address on acceptance.
- A command may wait briefly for a newly admitted owner to become visible, while status
  reads skip the wait.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/`.
