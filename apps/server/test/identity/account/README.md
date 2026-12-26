# Account details

Check what a member can see about their own sign-in, groups and personal assistant.

## What it is responsible for

Keep account details private when a member loses access during a read. Show progress
through the welcome questions even when the computer is still being set up. Never
guess missing identity details from the original invitation.

## Main files

- [Account requests](../../account-http.test.ts) compare HTTP replies with the saved
  membership, assistant and group records. They also check that reads never write events.
- [Examples](examples.ts) name the expected account states and replies independently
  of the route.

## How it connects

The tests send signed requests to Server and check the replies against the
[member contract](../../../../../libs/protocol/people/members/README.md).
Each test supplies its own event history on a fresh store, controls the database
response and sets the result of the permission check.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/account-http.test.ts
```
