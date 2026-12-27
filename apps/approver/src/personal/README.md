# Personal approval settings

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Approver](../../README.md) › [Private permission listener](../README.md) › Personal approval settings

**Letting an assistant use a member's private key**

Read the installation's settings → **Check stores and certificates** → Open the private listener

A service that approves the use of personal keys must first know which installation it
serves. These startup checks confirm its settings, certificates and access to permission
records. Only then can Agent Gateway connect and ask for an approval.

## What it is responsible for

Require one private listener, a silo with an existing permission model and
read-only access to the event log. Keep Gateway and Budget credentials out of
the standalone process.

## Main files

[settings.ts](settings.ts) validates the environment and chooses one IP address.
[Authz](../../../../libs/authz/settings/README.md) checks the silo and OpenFGA settings.
[credentials.ts](credentials.ts) checks the installation name on the listener certificate. The shared
[approval settings](../../../../libs/tools/credentials/approval/src/settings.ts)
load one role and check its lifetime, purpose and matching private key.

## How it connects

The personal approval process uses these checks at startup, before it accepts a connection
from Agent Gateway.

[personal-main.ts](../personal-main.ts) checks both stores before starting the
[listener](../approval.ts). The [private protocol](../../../../libs/tools/credentials/approval/README.md)
verifies the roles and the dedicated certificate authority during the exchange.

### Business logic

- The installation must already have a permission model, and the service may only read its
  event log.
- Each certificate must be within its lifetime, suit its purpose and match its private key.
- Gateway and Budget credentials stay out of this separate process.

## How to run or test it

See the [required settings](../../README.robot.md#standalone-process).
Run `nice -n 10 npx vitest run apps/approver/test/personal-main.test.ts` for
[process and configuration checks](../../test/personal-main.test.ts).
