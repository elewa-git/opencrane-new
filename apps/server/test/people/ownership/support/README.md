# Ownership test process

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [People requests in Server](../../README.md) › [Ownership request tests](../README.md) › Ownership test process

**Testing competing ownership changes**

Coordination test starts workers → **Run one side of the change** → Compare which change took effect

Two people can change an organisation's ownership at almost the same moment. This helper
runs one side of that situation in its own process, so a test can hold a removal while
another process confirms the new owner. If it reported the wrong result or acted out of
order, the ownership test could no longer show which change took effect.

## What it is responsible for

Receive one test operation at a time. Return the result or failure to the
parent so it can check which change took effect.

## Main files

[The worker](ownership-process.ts) receives the fixture settings and
checks each request from the ownership test before running it. It can prepare a
removal and wait while another process confirms the new owner.

## How it connects

The coordination test sends each worker one operation at a time, reads its result or failure
and closes the workers at the end.

[The coordination test](../ownership-coordination.test.ts) starts the
workers with the same NATS, PostgreSQL and OpenFGA services. It controls
the order of the requests and closes the workers when the test finishes.

## How to run or test it

Use the [ownership suite](../README.md) to supply the worker settings
and send the requests.
