# Classifying instance failures

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool instances](../../README.md) › [Hosted tool results](../README.md) › Classifying instance failures

**Managing a running hosted tool**

Find a reason to refuse → **Classify the refusal** → Choose what the caller sees

When a request about a hosted tool is refused, the service needs a consistent reason and the
caller needs a safe reply. This code keeps the allowed reasons in one place. It also
separates the public reason from the diagnostic message and names whether a saved change was
confirmed.

## What it is responsible for

Separate the public reason from the diagnostic message on the error.

## Main files

[Outcome](outcome.ts) says whether the service confirmed the saved change.
[Refusal](refusal.ts) defines the error class and the set of allowed reasons.

## How it connects

Instance commands raise the refusal, and Server chooses which details the caller can see.

The [instance commands](../../main/src/commands.ts) raise
the error. [Server](../../../../../apps/server/src/integrations/instances/instance-routes.ts)
chooses which details the caller can see.

### Business logic

- Every refusal uses one of the allowed reasons.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
