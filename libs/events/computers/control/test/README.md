# Control lease examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Computer events](../../README.md) › [Desktop control events](../README.md) › Control lease examples

**Testing desktop control lease transitions**

Load control record examples → **Run the saved event checks** → Report any wrong result

Server must know when it can rely on proof that a member has stopped sending input. These
tests use fixed examples of earlier control records, valid leases, renewals and uncertain
closures. A failure warns that an uncertain closure could be treated as confirmed or that a
valid lease record could become unreadable.

## What it is responsible for

Distinguish earlier records, valid leases and renewals from uncertain closure.

## Main files

[Control examples](control.test.ts) check the fields required at each step.

## How it connects

The tests use the [saved event checks](../src/control.ts) without starting a Computer.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
