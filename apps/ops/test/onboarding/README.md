# Joining and welcome tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Joining and welcome tests

**Setting up a new member**

Save assistant choice → **Set up the member** → Recover unfinished welcome

New members choose whether they want a personal assistant. These tests check that operations
follows that choice and can finish welcome work after a restart. A failure could mean a
duplicate assistant or a welcome answer that is never confirmed.

## What it is responsible for

Deliver the same event again and check the assistant and computer counts.
Repeat a welcome job when its earlier attempt failed or its queue entry
was lost. Check that the member’s answer is saved only once.

## Main files

- [Assistant choices](assistant-choice.test.ts) cover opting out and
  provisioning one personal assistant with its own computer.
- [Interrupted provisioning](assistant-choice-crash.ts) runs in a separate
  process so the test can interrupt work and inspect the saved events.
- [Personal keys](personal-keys.test.ts) checks that a member who chose no
  assistant still gets one private key, even after a restart.
- [Welcome recovery](welcome-recovery.test.ts) restarts the dispatcher
  after a failed or missing job. It also rejects a changed job with the original answer ID.

## How it connects

The [onboarding handlers](../../../../libs/agents/personal/onboarding/README.md)
read the member’s saved answers. The [worker fixture](../workers/README.md)
runs the dispatcher against a real event log and PostgreSQL queue.

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/onboarding/`.
