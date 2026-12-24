# Gateway checks

Check which Computer and turn credentials the gateway accepts and how
the worker prepares a published tool catalogue.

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

[Authentication](../../../../libs/auth/main/README.md) issues credentials.
The [catalogue worker](../../../../libs/tools/catalogue/README.md) prepares
routes from saved events. The tests use NATS and a disposable database.

## How to run or test it

With Docker and the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/gateway/`.
