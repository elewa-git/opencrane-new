# People test fixtures

Prepare the access changes that Server tests need before an invitation or during an active session.

## What it is responsible for

Give invitation tests an owner and a pending invitation. Count reads of one
admission receipt. Prepare a removal with a real review so a test can choose
exactly when the member loses access.

## Main files

- [First owner](first-owner.ts) supplies the claim, ownership records and invitation settings.
- [Admission settings](admission.types.ts) describe which account and receipt a scenario uses.
- [Member receipts](member-receipts.ts) makes a second read of the same receipt fail.
- [Reviewed removal](reviewed-removal.ts) signs in an admin and returns a function
  that submits the reviewed request.

## How it connects

The [invitation tests](../../people/invitations/README.md) check the first
member read. The [gateway test](../../tools/access/removal-gateway.test.ts) and
[viewer test](../../computers/viewing/sessions/live-view-activity.test.ts) exercise revocation through
Server and OpenFGA. Each test owns its own services and assertions.

## How to run or test it

Run the first member read checks from the repository root with the test services available.

```sh
nice -n 10 npm test -- apps/server/test/people/invitations/accepting/first-member-reads.test.ts
```
