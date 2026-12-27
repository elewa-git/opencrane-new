# Tool registration and catalogue checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool catalogue](../README.md) › Tool registration and catalogue checks

**Adding a remote tool service and keeping its tool list current**

Administrator registers a service through Server → **Registration is saved and its catalogue is checked** → Administrator sees the outcome and next step

A remote service can change the tools it offers after setup. Regular checks by the running
gateway help keep tool calls tied to a list that has been inspected.

## Where it fits

Server uses the registration code to save a remote service and read its latest discovery or
startup outcome. The agent gateway app uses the monitor to check configured services and record
an inspection or a changed catalogue.

### Business logic

```mermaid
flowchart TD
  decision{"Does the result match the latest registration?"} -->|Yes| accepted["Show the discovery result"]
  decision -->|No| other["Leave the older result out"]
```

- The same remote address keeps one identity within a silo.
- Tool calls wait until the remote catalogue has been checked.
- Registering a service or recording its catalogue does not approve access to its tools.

[Catalogue source](src/README.md) · [Technical guide](README.robot.md)
