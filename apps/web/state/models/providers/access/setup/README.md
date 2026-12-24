# Access during setup

Show whether grants have been checked for each model enabled during provider setup.

## What it is responsible for

Match each result to the saved revision. Discard results from an earlier model list or a
connection the administrator can no longer manage.

## Main files

The [setup store](provider-setup-access.store.ts) keeps a separate check for each model.

## How it connects

The [setup
panel](../../../../../src/app/features/models/providers/access/setup/provider-setup-access.component.ts)
reports changes from the [access editor](../README.md). A successful paid check cannot grant
access.

## How to run or test it

Run the [setup tests](provider-setup-access.store.spec.ts) with the [provider
suite](../../README.md#how-to-run-or-test-it).
