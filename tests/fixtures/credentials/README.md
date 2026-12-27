# Credential test services

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Credential test services

**Testing connected accounts**

Create a synthetic account → **Interrupt a renewal or removal** → Check the recovered account state

Connected accounts need to survive awkward moments, such as a provider's reply being lost
during renewal. These local services recreate those moments with temporary data and made-up
credentials. A failure could mean that renewal does not recover properly or that a private
copy remains after access is removed.

## What it is responsible for

Give the renewal and revocation tests the same local account, private journal
and provider behaviour. The tests can replay saved changes, refuse permission
or lose a reply without using real credentials.

## Main files

The [fixture source](src/README.md) starts and closes the local services.
The account tests choose which changes to make during a request.

## How it connects

Accounts tests use these services for renewal, while Models tests use them for revocation,
cleanup and checking the identity of a saved copy.

[Accounts](../../../libs/tools/accounts/oauth/renewal/test/README.md) tests renewal.
[Models](../../integration/models/credential-custody/test/connection-custody.test.ts) checks
revocation, cleanup and the identity of a saved private copy. Both use
temporary directories, real permissions and a local test event store.

## How to run or test it

Follow the [renewal test instructions](../../../libs/tools/accounts/oauth/renewal/README.robot.md#verification).
Run the Models custody suite separately to exercise the same fixtures during removal.
