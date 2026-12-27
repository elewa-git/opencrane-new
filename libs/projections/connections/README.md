# Connection projections

A member can save several profiles for the same tool server.
The profile list needs a stable order even when a credential changes.

## What it is responsible for

Build a searchable index from personal connection events. Only the account
reader decides whether a member may see a profile and whether it is usable.

## Main files

[Profiles](profiles/README.md) records the first saved position of each
member's profile within the selected server and installation.

## How it connects

[Ops](../../../apps/ops/src/projector/README.md) runs the projection.
[Tools](../../tools/accounts/README.md) loads the identifiers, checks the
latest account history and verifies current membership.

## How to run or test it

Use the [rebuild and list checks](profiles/README.md#how-to-run-or-test-it).
