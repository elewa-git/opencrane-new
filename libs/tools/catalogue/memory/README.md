# Built-in Memory tool setup

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool catalogue](../README.md) › Built-in Memory tool setup

**Preparing the built-in Memory tools during installation**

Installation setup begins → **Memory policy is installed or resumed** → Permissions refer to the reviewed tools

Installation can be interrupted before the Memory policy is complete. Resuming it safely means
an administrator does not lose choices made since the first attempt.

## Where it fits

The package bootstrap and the development stack setup call this package. It saves the remaining
policy steps so that setup can continue from its own earlier work.

### Business logic

```mermaid
flowchart TD
  decision{"Has an administrator replaced the policy?"} -->|Yes| accepted["Keep the administrator's policy"]
  decision -->|No| other["Resume the built-in setup"]
```

- Keep any later policy choices made by an administrator.
- Resume only from this installation's own registration, discovery or review.

[Memory policy source](src/README.md) · [Technical guide](README.robot.md)
