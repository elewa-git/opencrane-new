# Startup checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Startup credentials for hosted tools](../README.md) › Startup checks

**Installing a hosted tool**

Receive the saved registration → **Check its credential declaration** → Save a refusal if needed

A hosted tool may ask for a credential when it is installed or each time it is called. This
code tells the installer why a saved request for credentials cannot be accepted.

## What it is responsible for

Tell the installer why a saved declaration cannot be accepted and prevent
a refusal from applying to a later registration.

## Main files

- [startup-credentials.ts](startup-credentials.ts) checks the declaration and the image digest.
- [hosted-registration-review.ts](hosted-registration-review.ts) saves a refusal if needed.

## How it connects

The installer passes in a registration event and may save a refusal, while the catalogue
status reader runs the same check without writing anything.

The [installer](../../../../../apps/agent-gateway/src/discovery/install-worker.ts)
supplies an event from [NATS JetStream](../../../../event-store/main/README.md).
The [status reader](../../../catalogue/main/src/registration.ts) uses the same
declaration check without asking the installer to write anything.

### Business logic

```mermaid
flowchart TD
  decision{"Can the declaration be accepted?"} -->|Yes| yesPath["No refusal is saved"]
  decision -->|No| noPath["Save a refusal for this registration"]
```

- The declaration and the image fingerprint are both checked.
- A refusal applies only to the registration it was made for, so it cannot block a later
  one.

## How to run or test it

Run the checks in the [package guide](../README.md#how-to-run-or-test-it).
