# Personal account renewal tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Tool account test helpers](../README.md) › Personal account renewal tests

**Checking account connections**

Prepare a saved account → **Interrupt or complete its renewal** → Compare the account with its events

A renewal can stop halfway, for example after the provider has replied but before the new
sign-in is saved. These tests interrupt each step and change a member's access along the
way. A failure could mean that a second worker can send the same token again, or that the
saved account no longer agrees with the events that created it.

## What it is responsible for

Check that only the original worker may renew a saved OAuth account. A worker
that starts later can recover a recorded response. It cannot send the token again.

## Main files

- [Refresh cases](refresh.test.ts) interrupt each step, change a member's access
  and compare the saved account with the events that created it.
- [Renewal steps](steps.ts) prepare an account, claim a renewal, send it to the
  local provider and save the replacement. Revocation tests use these same steps.

## How it connects

The revocation tests reuse these renewal steps, which run against a local tool provider with
real event and permission checks.

The [credential fixtures](../../../../../tests/fixtures/credentials/README.md)
run a local tool provider and a private copy store. The
[account workers](../../src/oauth/README.md) use real event and permission checks.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/accounts/test/renewal`
with the [local test services](../../../../models/main/README.robot.md#run-and-test).
Use `nice -n 10 npx tsc -p libs/tools/accounts --noEmit` to check the test inputs.
