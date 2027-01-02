# Gateway checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Gateway checks

**Checking gateway access**

A computer or turn changes → **Tests send requests through the gateway** → Accepted requests are checked

The gateway decides which requests from an assistant's computer get through. These tests
suspend, resume and lose a computer, then check which credentials still work. A failure
could mean an outdated credential is accepted, a valid one is refused or a stuck catalogue
update keeps the worker busy.

## What it is responsible for

Exercise Computer suspension, resume and loss against a real gateway.
Check the order of catalogue updates and ensure a cancelled preparation
cannot keep the worker busy past its deadline.

## Main files

- [Credentials](credentials.test.ts) checks which requests reach the
  test service after the Computer or turn changes.
- [Gateway configuration](gateway-configuration.test.ts) checks publication,
  withdrawal and interrupted preparation.

## How it connects

The credential checks run against a real gateway with a test service behind it, while the
catalogue checks follow publication, withdrawal and interrupted preparation.

[Authentication](../../../../libs/auth/main/README.md) issues credentials.
The [catalogue worker](../../../../libs/tools/catalogue/README.md) prepares
routes from saved events. The tests use NATS and a disposable database.

## How to run or test it

With Docker and the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/gateway/`.
