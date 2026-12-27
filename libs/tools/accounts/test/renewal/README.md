# Personal account renewal tests

Check when a member’s tool can renew its own sign-in.

## What it is responsible for

Check that only the original worker may renew a saved OAuth account. A worker
that starts later can recover a recorded response. It cannot send the token again.

## Main files

- [Refresh cases](refresh.test.ts) interrupt each step, change a member's access
  and compare the saved account with the events that created it.
- [Renewal steps](steps.ts) prepare an account, claim a renewal, send it to the
  local provider and save the replacement. Revocation tests use these same steps.

## How it connects

The [credential fixtures](../../../../../tests/fixtures/credentials/README.md)
run a local tool provider and a private copy store. The
[account workers](../../src/oauth/README.md) use real event and permission checks.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/accounts/test/renewal`
with the [local test services](../../../../models/main/README.robot.md#run-and-test).
Use `nice -n 10 npx tsc -p libs/tools/accounts --noEmit` to check the test inputs.
