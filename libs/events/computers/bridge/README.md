# Computer and running turn records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Computer events](../README.md) › Computer and running turn records

**Following a Computer and the turns that run on it**

A Computer or running turn has something to record → **This package groups the matching definitions** → The main registry includes both groups

People following a conversation need its history to show who had control of a Computer and what
a running turn reported. Without shared definitions, readers could interpret the same history
differently.

## Where it fits

The main event registry imports `computerEvents` and `bridgeEvents` directly. It receives two
sets of definitions and includes them in the shared event catalogue.

### Business logic

```mermaid
flowchart TD
  decision{"Is it a desktop lease or turn report?"} -->|Yes| accepted["Conversation catalogue"]
  decision -->|No| other["Computer lifecycle records"]
```

- Computer claims, restarts, retirement and changes of control keep their catalogue order
- Desktop leases and running turn reports belong to the conversation catalogue

[Computer and turn definitions](src/README.md) · [Technical guide](README.robot.md)
