# Computer access and control

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Auth](../README.md) › Computer access and control

**Running assistant turns and handing a Computer to a member**

Computer, turn and control events are saved in the event log → **This package rebuilds current state and issues or checks Computer credentials** → Server and model admission use the result in their own access decisions

A suspended Computer may still hold a credential issued earlier. Checking it against saved
events lets the caller refuse further work.

## Where it fits

Server's chat bridge reads the summary to see the current Computer, active turns and takeover
progress. Server's turn credential code and model admission use the credential functions to
issue or check a Computer's grant.

### Business logic

```mermaid
flowchart TD
  decision{"Idle confirmed before the deadline?"} -->|Yes| accepted["Turns and desktop are recorded as idle"]
  decision -->|No| other["The pause is recorded as expired"]
```

- A member takes control only after the bridge stops accepting work and the affected turns and
  desktop are confirmed idle
- One writer at a time may send input, within the approved lease

[Computer state and credentials](src/README.md) · [Computer state and credential tests](test/README.md) · [Technical guide](README.robot.md)
