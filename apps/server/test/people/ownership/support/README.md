# Ownership test process

Run one side of a concurrent ownership change in a separate Node process.

## What it is responsible for

Receive one test operation at a time. Return the result or failure to the
parent so it can check which change took effect.

## Main files

[The worker](ownership-process.ts) receives the fixture settings and
checks each request from the ownership test before running it. It can prepare a
removal and wait while another process confirms the new owner.

## How it connects

[The coordination test](../ownership-coordination.test.ts) starts the
workers with the same NATS, PostgreSQL and OpenFGA services. It controls
the order of the requests and closes the workers when the test finishes.

## How to run or test it

Use the [ownership suite](../README.md) to supply the worker settings
and send the requests.
