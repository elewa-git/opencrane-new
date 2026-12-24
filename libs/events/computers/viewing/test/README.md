# Desktop view examples

Check that records distinguish requests, sessions and leases.

## What it is responsible for

Test the expiry, Computer generation and reason for stopping or refusing a view.

## Main files

[View examples](views.test.ts) include a view with an explicit time zone,
a stop after access changes and a failure before a conversation is known.

[Control examples](control.test.ts) distinguish proof of control from earlier
records, renewals and requests to close an input session.

## How it connects

The [view validators](../src/views.ts) run in memory.
[Registry tests](../../../main/test/registry.test.ts) check the complete list of reasons.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
