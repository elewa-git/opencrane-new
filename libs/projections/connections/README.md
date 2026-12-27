# Connection projections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Connection projections

**Choosing a saved tool account**

Save a tool profile → **List profiles in order** → Check account access

A member may keep both a work and a personal profile for the same tool server. This part
keeps those profiles in a steady order, so the list stays familiar when a credential
changes. The member can then pick the account they want.

## What it is responsible for

Build a searchable index from personal connection events. Only the account
reader decides whether a member may see a profile and whether it is usable.

## Main files

[Profiles](profiles/README.md) records the first saved position of each
member's profile within the selected server and installation.

## How it connects

The background worker keeps the index up to date, and the account reader uses its
identifiers to look up each account's latest history.

[Ops](../../../apps/ops/src/projector/README.md) runs the projection.
[Tools](../../tools/accounts/README.md) loads the identifiers, checks the
latest account history and verifies current membership.

### Business logic

```mermaid
flowchart TD
  decision{"May the member see this profile?"} -->|Yes| yesPath["Show it with its status"]
  decision -->|No| noPath["Leave it out"]
```

- Each profile keeps the first position saved for it within the selected server and
  installation.
- Appearing in the index grants no access, because the account reader checks current
  membership and decides whether a profile can be seen and used.

## How to run or test it

Use the [rebuild and list checks](profiles/README.md#how-to-run-or-test-it).
