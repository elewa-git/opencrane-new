# Computer status

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Computer status

**Showing the state of an assistant's computer**

Computer events are saved in the event log → **This package turns them into status rows** → Server code reads the status for assistants and chat

People need to know whether an assistant's computer is ready or still recovering. Without a
confirmed ready state, a replacement could look usable too early.

## Where it fits

The operations projector includes this projection in its selection. It gets the definition that
keeps computer rows up to date, and the server's assistant routes also use this package.

### Business logic

```mermaid
flowchart TD
  decision{"Is the replacement ready?"} -->|Yes| accepted["Recovery is confirmed"]
  decision -->|No| other["Recovery stays visible"]
```

- Recovery stays visible while a replacement computer is being claimed.
- Only a ready state confirms that recovery has finished.

[Computer status source](src/README.md) · [Computer status tests](test/README.md) · [Technical guide](README.robot.md)
