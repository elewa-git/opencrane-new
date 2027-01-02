# Personal key and assistant stores

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Tool requests and drafts](../../README.md) › [Personal tools](../README.md) › Personal key and assistant stores

**Connecting a personal account**

Enter a personal key → **Verify it and choose assistants** → Confirm the saved choice

Some tools need a member's own key before they can reach an account. The website submits
that key to be checked and keeps track of which assistants the member chooses for the
account.

## What it is responsible for

Keep key verification separate from granting access. Keep the confirmed selection visible
while saving and check the original command after a lost reply.

## Main files

The [key store](personal-key.store.ts) clears and submits the form. The [assistant
store](key-assistants.store.ts) tracks changes to the [selection](key-assistants.types.ts).

## How it connects

The key controls supply the current profile and the member's choices, and Server checks
permission to use that profile.

The [key controls](../../../../src/app/features/tools/personal/credentials/README.md) supply
the current profile and the member’s choices. Server checks permission to use that profile.

### Business logic

- Verifying a key is separate from granting access to the account.
- The confirmed selection stays visible while a new choice is being saved.
- After a lost reply, the original command is checked.

## How to run or test it

Run the [key tests](personal-key.store.spec.ts) and [assistant
tests](key-assistants.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
