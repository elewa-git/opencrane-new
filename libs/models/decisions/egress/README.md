# Outbound web access checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Outbound web access checks

**Letting an assistant's computer reach an external website**

A computer asks to reach a website → **Check the destination, active turn, access and spending** → The decision server returns the result

An assistant should reach the web only for work that is still active and allowed. If the turn
check were skipped, a computer could keep contacting a website after the requester had left the
organisation.

## Where it fits

The decision server passes web access requests from a computer to this package. It gets back a
handler that sends each request to the matching check and answers the computer.

### Business logic

```mermaid
flowchart TD
  decision{"Do the turn, access and budget checks pass?"} -->|Yes| accepted["Web access allowed"]
  decision -->|No| other["Web access refused"]
```

- The requester must still belong to the organisation and have access to the team named by the
  turn.
- A web pass covers only the destination and computer turn it was issued for.

[Web access source](src/README.md) · [Restricted turn tests](test/README.md) · [Technical guide](README.robot.md)
