# Credential test services

Run account checks against local services with temporary data.

## What it is responsible for

Give the renewal and revocation tests the same local account, private journal
and provider behaviour. The tests can replay saved changes, refuse permission
or lose a reply without using real credentials.

## Main files

The [fixture source](src/README.md) starts and closes the local services.
The account tests choose which changes to make during a request.

## How it connects

[Accounts](../../../libs/tools/accounts/test/renewal/README.md) tests renewal.
[Models](../../../libs/models/main/test/connection-custody.test.ts) checks
revocation, cleanup and the identity of a saved private copy. Both use
temporary directories, real permissions and a local test event store.

## How to run or test it

Follow the [renewal test instructions](../../../libs/tools/accounts/test/renewal/README.md#how-to-run-or-test-it).
Run the Models custody suite separately to exercise the same fixtures during removal.
