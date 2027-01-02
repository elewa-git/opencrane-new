# Read the current tool catalogue state

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Read the current tool catalogue state

**Checking a tool catalogue before relying on it**

Catalogue events are saved → **Catalogue history is prepared and its state is read** → The caller uses that state in its own check

People setting up connections or using tools need decisions based on the recorded catalogue. An
outdated view could lead a caller to rely on a catalogue that has changed.

## Where it fits

The agent gateway's remote catalogue watch, personal connection setup and catalogue approval
use this library. It supplies catalogue history or state for their own decisions.

### Business logic

- Catalogue state informs a decision and does not grant tool access by itself.

[Catalogue state source](src/README.md) · [Technical guide](README.robot.md)
