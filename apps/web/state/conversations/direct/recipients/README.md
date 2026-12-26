# Reviewing conversation recipients

Keep the chosen people and the exact group membership a sender reviewed.

## What it is responsible for

Track each selected colleague once and reject a group larger than the
conversation limit. Keep the reviewed position with the list until sending.

## Main files

The [recipient picker](recipient-picker.store.ts) loads and checks the selection.
The [types](recipient-picker.types.ts) keep a reviewed group separate from a single person.

## How it connects

The [picker](../../../../src/app/features/conversations/recipients/README.md)
renders these choices. The [draft](../sending/draft.store.ts) uses the
reviewed list for the first message.

## How to run or test it

Run the [store checks](recipient-picker.store.spec.ts) for selection and stale
membership, then the [screen checks](../../../../src/app/features/conversations/recipients/README.md).
