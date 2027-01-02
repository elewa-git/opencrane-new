# Ownership checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Ownership messages](../README.md) › Ownership checks

**Changing who owns an organisation**

Submit an ownership change → **Check its fields and receipt** → Follow the permission updates

A new owner may appear in the saved record before all permission checks have caught up.
These checks set out what an ownership request must contain and what its receipt can show.
The person who made the change can then follow its progress.

## What it is responsible for

Check the owner list, the fields needed for each proposed change and the
receipt a person can use to follow its progress.

## Main files

[Ownership](ownership.ts) defines the actions and checks. The
[types](ownership.types.ts) describe only the fields the checks accept.

## How it connects

The website relies on these checks to match each receipt to a transfer or a step-down.

The [saved event fields](../../../../events/people/ownership/src/ownership.ts)
determine which details belong to a transfer or a step-down. A valid
reply cannot authorise a new change.

### Business logic

- The kind of change decides which saved details a receipt must contain.
- A valid reply describes a change already requested and cannot authorise a new one.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
