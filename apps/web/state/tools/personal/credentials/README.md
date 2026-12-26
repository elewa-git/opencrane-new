# Personal key and assistant stores

Check a personal key and record a member’s choice of assistants for that account.

## What it is responsible for

Keep key verification separate from granting access. Keep the confirmed selection visible
while saving and check the original command after a lost reply.

## Main files

The [key store](personal-key.store.ts) clears and submits the form. The [assistant
store](key-assistants.store.ts) tracks changes to the [selection](key-assistants.types.ts).

## How it connects

The [key controls](../../../../src/app/features/tools/personal/credentials/README.md) supply
the current profile and the member’s choices. Server checks permission to use that profile.

## How to run or test it

Run the [key tests](personal-key.store.spec.ts) and [assistant
tests](key-assistants.store.spec.ts) with the [tool store
suite](../../README.md#how-to-run-or-test-it).
