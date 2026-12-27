# Page token examples

A member can pick up where they left off while the list still matches.

## What it is responsible for

Check that a later request can resume only at the signed positions in the same view.

## Main files

[Page token tests](list-cursor.test.ts) use a fresh secret in each case.
They cover a valid zero generation and the refusal of another view, another
installation, a missing token part and invalid positions.

## How it connects

The tests use the [public reader](../src/list-cursor.ts). They need no database
or installed service. The [Server cases](../README.robot.md#verification)
also check access and how each route responds.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
