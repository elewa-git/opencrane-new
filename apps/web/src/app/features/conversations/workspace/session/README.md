# Assistant session checks

Check what a member can still see and do when the selected session changes.

## What it is responsible for

Cover the first visit, private drafts, delayed history and live replies.
Verify that a denied or closed session cannot keep offering protected actions.

## Main files

- [Provisioning](provisioning.spec.ts) follows a new assignment and opening a saved link.
- [Drafts](session-drafts.spec.ts) checks that drafts stay with the selected assistant.
- [Session checks](workspace-session.spec.ts) cover sending, stopping and losing access.
- [History](workspace-history.spec.ts) checks scroll position when live and older rows arrive.

## How it connects

The tests mount the [workspace](../workspace.component.ts) using controlled
[replies and socket messages](../../../../../../test/support/README.md).
The [conversation state](../../../../../../state/conversations/README.md)
decides which messages the current session may retain.

## How to run or test it

Run the session checks together to exercise changing chats while a reply is outstanding.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/session/**/*.spec.ts'
```
