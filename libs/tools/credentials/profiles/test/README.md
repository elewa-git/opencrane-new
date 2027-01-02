# Personal profile tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal tool profiles](../README.md) › Personal profile tests

**Connecting a personal tool account**

Record an account → **Test identity and replay matching** → Test storage and recovery together

Two services can use the same identifier for different people, and a save may be retried
after a lost reply. These tests check that accounts and repeated changes are matched
correctly. A failure could mean that two accounts are confused, or that a member receives
confirmation for someone else's change.

## What it is responsible for

Check both issuer and subject. Confirm a change only for the same member,
installation, command and payload. Changing field order must be harmless.

## Main files

[Profile tests](profile.test.ts) exercise both comparisons using a synthetic
credential reference. Require activation details for a receipt, even when an
older event without them remains readable.

## How it connects

Developers run them locally without any services, using a made-up credential reference,
while the Models tests cover membership, storage and recovery.

The [account reader](../src/account.ts) compares provider identities.
The [profile writer](../src/append.ts) checks the attempted event against
the saved one. Run the [Models tests](../README.robot.md#checks) to check
membership, storage and recovery together.

### Business logic

- Changing the order of fields must make no difference to a match.
- Older events without activation details stay readable but cannot produce a receipt.

## How to run or test it

Run the comparisons locally without starting any services.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/profiles/test
```
