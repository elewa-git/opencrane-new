# Ownership receipt examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Ownership messages](../README.md) › Ownership receipt examples

**Changing who owns an organisation**

Save an appointment or step-down → **Test old and new receipts** → Read the receipt in People

Older appointments may have been saved without a confirmation flag, and people still need to
read them. These tests keep those replies readable while rejecting receipts that mix up two
kinds of change. A failure could mean that an old appointment has become unreadable or that
a step-down wrongly names a successor.

## What it is responsible for

Keep older replies readable and reject a receipt whose fields belong to
a different change.

## Main files

[Ownership examples](ownership.test.ts) compare appointments and
step-downs, missing members and invalid confirmation flags. They also
check that zero is a valid starting position, that a step-down cannot
name a successor and that saved timestamps can include an offset.

## How it connects

The tests pass example replies to the ownership checks without sending requests or changing
an owner.

These tests pass saved replies to the [validator](../src/ownership.ts)
without sending requests or changing an owner.

<details>
<summary>Technical details</summary>

Older appointments can lack a confirmation flag. A transfer must still
name the person who made it.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/ownership/test` at the root.
