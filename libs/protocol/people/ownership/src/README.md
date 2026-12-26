# Ownership checks

A browser can show a recorded change before all permission checks use it.

## What it is responsible for

Check the owner list, the fields needed for each proposed change and the
receipt a person can use to follow its progress.

## Main files

[Ownership](ownership.ts) defines the actions and checks. The
[types](ownership.types.ts) describe only the fields the checks accept.

## How it connects

The [saved event fields](../../../../events/people/ownership/src/ownership.ts)
determine which details belong to a transfer or a step-down. A valid
reply cannot authorise a new change.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
