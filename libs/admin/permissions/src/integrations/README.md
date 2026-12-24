# Tool grants

Owners and admins can review a tool server's grants and choose recipients.

## What it is responsible for

Check admin membership, obtain grants and save a change only against current records.

## Main files

- [access-reads.ts](access-reads.ts) lists grants and potential recipients.
- [access-changes.ts](access-changes.ts) saves a grant and looks up a previous command.

## How it connects

[Catalogue](../../../../tools/catalogue/README.md) checks the tool and the intended
recipient. [Requests](../../../requests/README.md) identifies the caller.

## How to run or test it

Run the [tool tests](../../README.md#how-to-run-or-test-it) from the repository root.
