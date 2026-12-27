# Tool grants

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Administration](../../../README.md) › [Organisation permissions](../../README.md) › [Permission operations](../README.md) › Tool grants

**Managing tool server access**

Receive the verified member → **Check admin membership and records** → List or save grants

Owners and admins need to see who can already use a tool server before they choose another
recipient. The code here lists current grants and potential recipients, saves a grant only
against current records and looks up an earlier command.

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
