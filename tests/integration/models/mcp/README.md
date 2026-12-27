# Tool publication and call timing checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Tool publication and call timing checks

**Reviewing discovered tools for publication and sending an approved personal tool call**

Discovery records a tool catalogue or a member requests a personal call → **These checks shift catalogue state, cancellation and time at sensitive moments** → A developer confirms that the saved outcome matches the approval

Approval can go stale while a catalogue refreshes or a secure connection opens. Someone could
then publish a changed tool or send a call after its permission window closed.

## Where it fits

Changes to tool review, catalogue monitoring or personal dispatch are the reason to run this
suite. Its results point the developer to the stage where an approval and its outcome disagree.

### Business logic

```mermaid
flowchart TD
  decision{"Did a later discovery change the reviewed tool?"} -->|Yes| accepted["Refuse the old publication"]
  decision -->|No| other["Continue preparing publication"]
```

- A publication must still match the latest discovery when it is prepared.
- Permission timing applies up to the moment of sending, including time spent on the TLS
  handshake.

[Stale reviews and late sends](test/README.md) · [Technical guide](README.robot.md)
