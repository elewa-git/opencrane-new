# Personal profile replay examples

Keep earlier sign-in, renewal and account choices readable during replay.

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

Run [profile replay](../src/personal.ts) and [selection replay](../src/selection.ts)
without a service, token
or event store. Never derive these examples from the calculation under test.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/history/test`.
