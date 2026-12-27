# Account setup tests

Check the objects available to Server before it registers a form.

## What it is responsible for

Keep an absent file distinct from an invalid installation. Check the receiver
for a synthetic submission and ensure renewal exposes no credential reader.

## Main files

[Startup cases](open.test.ts) intercept storage and check the returned methods.

## How it connects

The tests use a disposable NATS store with no selected account. The
[Server startup checks](../../../../apps/server/test/process/startup/README.md)
inspect what the real entry point hands to the two forms.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) with local NATS available.
