# Personal profile tests

Compare account identities and replayed profile changes.

## What it is responsible for

Check both issuer and subject. Confirm a change only for the same member,
installation, command and payload. Changing field order must be harmless.

## Main files

[Profile tests](profile.test.ts) exercise both comparisons using a synthetic
credential reference. Require activation details for a receipt, even when an
older event without them remains readable.

## How it connects

The [account reader](../src/account.ts) compares provider identities.
The [profile writer](../src/append.ts) checks the attempted event against
the saved one. Run the [Models tests](../README.robot.md#checks) to check
membership, storage and recovery together.

## How to run or test it

Run the comparisons locally without starting any services.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/profiles/test
```
