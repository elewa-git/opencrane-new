# Checking key status

Check how a change to a key affects the next request for the same fact.

## What it is responsible for

Verify that a missing key interrupts the check and a deleted key hides the fact.

## Main files

[Key status](key-status.test.ts) checks a single revision before and after
provisioning and again after deletion.

## How it connects

The test uses [Projections](../../../projections/main/README.md) to create
a temporary key directory. It needs no database or running service.

## How to run or test it

Run `nice -n 10 npx vitest run libs/memory/recorded-facts/test` from the repository root.
