# Gateway tool settings

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Gateway tool settings](../README.md) › Gateway tool settings

**Bringing reviewed tool settings to the running gateway**

A tool publication is saved in the event log → **Settings are prepared and the latest request is delivered** → The gateway's loaded settings are checked

Administrators need the gateway to use the latest saved tool settings. Checking the publication
first stops an unconfirmed one from becoming a gateway update.

## Where it fits

The Ops worker uses the preparation handler when a publication event triggers a job, and the
prepared request is then ready for delivery. The Server's models process uses the delivery
worker to send the latest request and check what the gateway received.

### Business logic

```mermaid
flowchart TD
  decision{"Is a delivery already running?"} -->|Yes| accepted["Share the current attempt"]
  decision -->|No| other["Deliver the latest request"]
```

- Prepare settings only for a publication confirmed in the event log.
- Deliver only while the worker holds the gateway lease.

[Preparation and delivery](src/README.md) · [Technical guide](README.robot.md)
