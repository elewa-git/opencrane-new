# Member departure tests

Check which access rights and personal resources change when a member
leaves. Verify that other members and their shared assistants keep working.

## What it is responsible for

Replay the saved removal when a worker loses a reply or runs out of time.
Check that completion waits for permission changes and any open turn on
the personal computer. Verify that a returning member keeps their new grants.

## Main files

[Departure cleanup](departure-cleanup.test.ts) covers group access, grants,
personal assistants and computer suspension. It also previews the worker
upgrade without changing the event log.

## How it connects

The [Ops handler](../../src/departure-cleanup.ts) calls
[People](../../../../libs/people/main/src/membership/departure/README.md)
to check the saved removal. Tests use NATS for the event log, PostgreSQL for
the member list and OpenFGA for access checks.

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/people/`.
