# Personal approval settings

Check the installation before accepting a connection from Agent Gateway.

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

[personal-main.ts](../personal-main.ts) checks both stores before starting the
[listener](../approval.ts). The [private protocol](../../../../libs/tools/credentials/approval/README.md)
verifies the roles and the dedicated certificate authority during the exchange.

## How to run or test it

See the [required settings](../../README.robot.md#standalone-process).
Run `nice -n 10 npx vitest run apps/approver/test/personal-main.test.ts` for
[process and configuration checks](../../test/personal-main.test.ts).
