# Page token examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [List pagination](../README.md) › Page token examples

**Browsing a long list**

Sign a position → **Try matching and altered tokens** → Compare the results

A faulty page token could make a member skip rows or resume in the wrong list. These
examples check that a valid position works in the same view. They also check that tokens
from another view or installation, incomplete tokens and invalid positions are refused.

## What it is responsible for

Check that a later request can resume only at the signed positions in the same view.

## Main files

[Page token tests](list-cursor.test.ts) use a fresh secret in each case.
They cover a valid zero generation and the refusal of another view, another
installation, a missing token part and invalid positions.

## How it connects

Maintainers run these cases without a database or installed service, while the separate
Server cases check access and how each route responds.

The tests use the [public reader](../src/list-cursor.ts). They need no database
or installed service. The [Server cases](../README.robot.md#verification)
also check access and how each route responds.

<details>
<summary>Technical details</summary>

A member can pick up where they left off while the list still matches.

</details>

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
