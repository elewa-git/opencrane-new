# Personal connection tests

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Personal tool connections protocol](../README.md) › Personal connection tests

These tests protect the messages used when a member saves a key, chooses assistants or manages a profile.

## Main files

- [key-assistants.test.ts](key-assistants.test.ts) requires session access information and a positive selection revision.
- [personal-key.test.ts](personal-key.test.ts) distinguishes key receipts and validates a saved change reference. It also checks saved sign-in references and consent details.
- [personal-profiles.test.ts](personal-profiles.test.ts) checks that profile details omit selection data and lists accept only personal rows. It also distinguishes a saved change from an unrelated confirmation.

## Boundaries

These tests cover shared contracts. Live provider sign-in, permission decisions and account storage belong to the callers.

## Verification

Check the package types with this command.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-personal
```

A type check does not show that these behaviour tests pass.

## Related files

- [Protocol source](../src/personal-connections.ts)
- [Package overview](../README.md)
