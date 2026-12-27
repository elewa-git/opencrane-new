# Model grants

Owners and admins can review a model's grants and edit one recipient at a time.

## What it is responsible for

Check current authority, compare the expected sequence and report uncertain outcomes.

## Main files

- [access-routes.ts](access-routes.ts) connects the settings operations and lists grants.
- [access-changes.ts](access-changes.ts) records and confirms the requested change.

## How it connects

[Models](../../../../models/README.md) checks provider authority.
[Requests](../../../requests/README.md) reports a conflict when a target changes.
The [Admin API tests](../../../../../apps/admin-api/test/README.md) use the same
routes with an additional Gateway check for [website changes](../egress/README.md).

## How to run or test it

Run the [model tests](../../README.md#how-to-run-or-test-it) from the repository root.
