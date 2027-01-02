# Account setup tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Personal account setup](../README.md) › Account setup tests

**Connecting a personal account**

Prepare a store with no selected account → **Check what account setup returns** → Check the key and renewal operations

Before Server offers a sign-in or key form, it must hold the right operations and nothing
that reads credentials. These tests inspect what account setup returns, using a disposable
store and a synthetic submission. A failure could mean that a missing file is confused with
a broken installation, a submission reaches the wrong receiver or renewal exposes a
credential reader.

## What it is responsible for

Keep an absent file distinct from an invalid installation. Check the receiver
for a synthetic submission and ensure renewal exposes no credential reader.

## Main files

[Startup cases](open.test.ts) intercept storage and check the returned methods.

## How it connects

Maintainers use these results alongside the Server startup checks, which inspect what the
real entry point hands to the two forms.

The tests use a disposable NATS store with no selected account. The
[Server startup checks](../../../../apps/server/test/process/startup/README.md)
inspect what the real entry point hands to the two forms.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) with local NATS available.
