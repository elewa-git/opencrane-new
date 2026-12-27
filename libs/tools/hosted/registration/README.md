# Hosted tool registration

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Hosted tools](../README.md) › Hosted tool registration

**Adding a hosted tool image and requesting its check**

An administrator submits a hosted image → **The registration is saved and its image check is queued** → The scanner is asked to claim the image

Administrators need to retry a registration safely. Each retry stays tied to the same server
and change, so a repeated request does not become a separate registration.

## Where it fits

The Server's integration routes use the registration operation for an administrator command and
receive the saved registration receipt. The Ops worker uses the image check handler for queued
checks and the recovery operation to restore missing jobs.

### Business logic

```mermaid
flowchart TD
  decision{"Does the image check already have a receipt or queued event?"} -->|Yes| accepted["Keep the existing record"]
  decision -->|No| other["Restore the missing job"]
```

- Match every retry to the saved administrator command.
- Queue an image check only for the recorded registration or an authorised retry.

[Registration and image checks](src/README.md) · [Package boundary tests](test/README.md) · [Technical guide](README.robot.md)
