# Classifying instance failures

Keep the reasons for a refused hosted tool request in one place.

## What it is responsible for

Separate the public reason from the diagnostic message on the error.

## Main files

[Outcome](outcome.ts) says whether the service confirmed the saved change.
[Refusal](refusal.ts) defines the error class and the set of allowed reasons.

## How it connects

The [instance commands](../../main/src/commands.ts) raise
the error. [Server](../../../../../apps/server/src/integrations/instances/instance-routes.ts)
chooses which details the caller can see.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
