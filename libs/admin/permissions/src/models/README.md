# Model grants

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Administration](../../../README.md) › [Organisation permissions](../../README.md) › [Permission operations](../README.md) › Model grants

**Managing model access**

Check current authority → **Check whether the target changed** → Save and confirm the grant

Owners and admins can review who may use a model and change access for one recipient at a
time. The handlers here check the caller's current authority and compare the saved position
the edit expects, so a changed target is reported as a conflict. They then save and confirm
the grant, or report that the outcome is uncertain.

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
