# Member departure tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Member departure tests

**Checking a member's departure**

A member is removed → **Tests interrupt the cleanup** → Remaining access is checked

When someone leaves, their access should end without disrupting colleagues or shared
assistants. These tests repeat the removal after a lost reply or a timeout. A failure could
mean a former member keeps access, cleanup finishes too early or a returning member loses
their new grants.

## What it is responsible for

Replay the saved removal when a worker loses a reply or runs out of time.
Check that completion waits for permission changes and any open turn on
the personal computer. Verify that a returning member keeps their new grants.

## Main files

[Departure cleanup](departure-cleanup.test.ts) covers group access, grants,
personal assistants and computer suspension. It also previews the worker
upgrade without changing the event log.

## How it connects

The tests check the member list, access permissions and the personal computer, including any
turn still open on it. They also preview the worker upgrade without changing the event log.

The [Ops handler](../../src/departure-cleanup.ts) calls
[People](../../../../libs/people/main/src/membership/departure/README.md)
to check the saved removal. Tests use NATS for the event log, PostgreSQL for
the member list and OpenFGA for access checks.

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/people/`.
