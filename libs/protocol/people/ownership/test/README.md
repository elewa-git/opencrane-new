# Ownership receipt examples

Older appointments can lack a confirmation flag. A transfer must still
name the person who made it.

## What it is responsible for

Keep older replies readable and reject a receipt whose fields belong to
a different change.

## Main files

[Ownership examples](ownership.test.ts) compare appointments and
step-downs, missing members and invalid confirmation flags.

## How it connects

These tests pass saved replies to the [validator](../src/ownership.ts)
without sending requests or changing an owner.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/ownership/test` at the root.
