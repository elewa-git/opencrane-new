# Read recorded profile changes

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal tool history](../README.md) › Read recorded profile changes

**Rebuilding a personal account's history**

Receive the account's saved events → **Check each change in order** → Return the latest profile and choice

A delayed message could make an old account choice look current. To prevent that, each
recorded change is checked against the one before it and closed operations are remembered.
No credentials are opened.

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

The caller reads the event log and checks membership, then uses the rebuilt state to find
the member's current profile and choice.

Use the [profile states](../../../../protocol/tools/personal/src/personal-connections.ts),
[connection records](../../../../events/connections/main/README.md),
[event digests](../../../../events/digest/README.md),
[account comparisons](../../profiles/README.md) and
[renewal rules](../../oauth/README.md). The caller reads the event log and
checks membership.

### Business logic

```mermaid
flowchart TD
  decision{"Is the operation still open?"} -->|Yes| yesPath["Check the recorded change"]
  decision -->|No| noPath["Prevent its reuse"]
```

- Each key replacement, sign-in or renewal must follow the previous recorded state.
- A delayed reply cannot reuse a closed operation.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) to verify
rotation, sign-in and renewal.
