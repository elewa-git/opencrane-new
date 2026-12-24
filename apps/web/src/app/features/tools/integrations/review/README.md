# Reviewing an integration for publication

Let an administrator confirm the account requirement and inspect the current audience.

## What it is responsible for

Ask for a read-only identity tool when members need a personal key. Keep publication
unavailable while required checks are missing or stale.

## Main files

The [account review](account-review.component.ts) shows which identity check will run. The
[confirmation](initial-review-confirmation.component.ts) presents the reviewed settings and
audience.

## How it connects

The [detail page](../details/README.md) opens this review. The [publication
store](../../../../../../state/tools/publication/README.md) checks the saved choices and
original command.

## How to run or test it

Run the [review scenarios](checks/README.md) for an initial setup and changes to an existing
tool.
