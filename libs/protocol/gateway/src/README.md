# Refusal fields

Share the headers and safe messages for a refused Gateway request.

## What it is responsible for

Keep the reply values identical across the services handling a denial.

## Main files

[refusal.ts](refusal.ts) defines the request ID, marker, reason and failure messages.

## How it connects

[Models](../../../models/main/src/decision.ts) and the
[Budget receiver](../../../budgets/writer/src/settlement.ts) write those replies.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
