# Event dispatcher

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Handlers](../README.md) › Event dispatcher

**Turning saved events into handler work**

An event reaches the event log → **The dispatcher queues its jobs and saves a checkpoint** → Workers run the queued jobs

The saved checkpoint tells a restarted worker where to continue. Without it, a restart could
miss events or queue them again.

## Where it fits

The Ops worker starts dispatching, while Ops provisioning uses the setup functions. A separate
Ops upgrade command calls `upgradeHandlers` and uses its report to show what changed.

### Business logic

```mermaid
flowchart TD
  decision{"Have the subscriptions changed?"} -->|Yes| accepted["Report the required upgrade"]
  decision -->|No| other["Continue from the checkpoint"]
```

- Only one dispatcher may work on a silo at a time.
- Subscription upgrades run only while workers are stopped.

[Dispatch and upgrades](src/README.md) · [Upgrade session checks](test/README.md) · [Technical guide](README.robot.md)
