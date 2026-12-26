# Startup checks

A hosted tool can request a credential during installation or for each call.

## What it is responsible for

Tell the installer why a saved declaration cannot be accepted and prevent
a refusal from applying to a later registration.

## Main files

- [startup-credentials.ts](startup-credentials.ts) checks the declaration and the image digest.
- [hosted-registration-review.ts](hosted-registration-review.ts) saves a refusal if needed.

## How it connects

The [installer](../../../../../apps/agent-gateway/src/discovery/install-worker.ts)
supplies an event from [NATS JetStream](../../../../event-store/main/README.md).
The [status reader](../../../catalogue/src/registration.ts) uses the same
declaration check without asking the installer to write anything.

## How to run or test it

Run the checks in the [package guide](../README.md#how-to-run-or-test-it).
