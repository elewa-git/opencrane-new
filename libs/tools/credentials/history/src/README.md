# Read recorded profile changes

Rebuild a profile and a member’s choice of account without opening any credentials.

## What it is responsible for

Check how each recorded change follows the previous one. Retain closed
operations so delayed replies cannot reuse them.

## Main files

[Personal history](personal.ts) identifies the account stream and checks
bearer keys, sign-in attempts and renewals.
[Selection history](selection.ts) checks who made each choice and whether
a later change cleared it.
[History types](personal.types.ts) describe the saved state and the records
needed to check consent and recognise a saved account choice.

## How it connects

Use the [profile states](../../../../protocol/tools/personal/src/personal-connections.ts),
[connection records](../../../../events/connections/main/README.md),
[event digests](../../../../events/digest/README.md),
[account comparisons](../../profiles/README.md) and
[renewal rules](../../oauth/README.md). The caller reads the event log and
checks membership.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) to verify
rotation, sign-in and renewal.
