# Personal tools

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Tool requests and drafts](../README.md) › Personal tools

**Using your own apps**

Open My tools → **Choose an app and its restrictions** → Connect or manage an account

Members need one place to see the apps available to them and limit what each tool may do.
This part keeps that list and those personal restrictions up to date. It also identifies
missing connections in chat.

## What it is responsible for

A connection identifies an account. Permission to use that account still depends on the
member’s choices and the organisation’s rules.

## Main files

The [app store](my-tools.store.ts) uses [list states](my-tools.types.ts) for searches and
refreshes. The [notice store](personal-connection-notice.store.ts) identifies missing
connections in chat. The [permissions store](tool-permissions.store.ts) records Ask or Block
for a tool.

## How it connects

My tools uses this information to open saved profiles, keys and assistant choices, or
provider sign-in for the selected app.

[My tools](../../../src/app/features/tools/personal/README.md) opens [saved
profiles](connections/README.md), [keys and assistant choices](credentials/README.md) or
[provider sign-in](oauth/README.md) for the selected app.

### Business logic

- A connection identifies an account, while permission to use it still depends on the
  member's choices and the organisation's rules.
- A member can record Ask or Block for a tool.

## How to run or test it

Run the [notice tests](personal-connection-notice.store.spec.ts) with the [tool store
suite](../README.md#how-to-run-or-test-it).
