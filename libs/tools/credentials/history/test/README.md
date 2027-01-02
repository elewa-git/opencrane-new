# Personal profile replay examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal tool history](../README.md) › Personal profile replay examples

**Testing personal account history**

Prepare fixed account records → **Replay them with one detail changed** → Confirm the expected account state

Records of earlier sign-ins and account choices must stay readable as the software changes.
These examples replay known events and alter details such as the member or event order. A
failure could mean that a cleared account returns, or that a renewal is mistaken for the
original consent.

## What it is responsible for

Check the saved operation ID and generation. Reject a renewal confirmation
on the original consent and a consent confirmation on a renewal. Confirm
that a repeated or invalid record cannot restore a cleared account.

## Main files

[Consent and renewal examples](confirmation.test.ts) supply fixed stream names, event IDs
and a synthetic credential reference. [Choice examples](selection.test.ts)
change one field at a time to check the member, stream and event order.
They also check that a company account belongs to the same installation.

## How it connects

Maintainers compare the replay code with these independently written examples, which use a
synthetic credential reference and need no running service.

Run [profile replay](../src/personal.ts) and [selection replay](../src/selection.ts)
without a service, token
or event store. Never derive these examples from the calculation under test.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/history/test`.
