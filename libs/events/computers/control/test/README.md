# Control lease examples

Check when Server can rely on proof that the member has stopped sending input.

## What it is responsible for

Distinguish earlier records, valid leases and renewals from uncertain closure.

## Main files

[Control examples](control.test.ts) check the fields required at each step.

## How it connects

The tests use the [saved event checks](../src/control.ts) without starting a Computer.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
