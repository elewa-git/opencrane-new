# Personal profile replay examples

Keep earlier sign-in and renewal records readable after the operation ID
calculation changes location.

## What it is responsible for

Check the saved operation ID and generation. Reject a renewal confirmation
on the original consent and a consent confirmation on a renewal.

## Main files

[Consent and renewal examples](confirmation.test.ts) supply fixed event IDs
and a synthetic credential reference.

## How it connects

Run [personal profile replay](../src/personal.ts) without a service, token
or event store. Never derive these examples from the calculation under test.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/history/test`.
