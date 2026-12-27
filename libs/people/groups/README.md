# Member groups

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [People and access](../README.md) › Member groups

**Organising members into groups**

Someone requests a group change → **The library checks current membership and the group's saved history** → The caller receives a new or previously saved result

People rely on group lists to show who belongs together. Checking the saved history prevents an
outdated edit from replacing a colleague's newer change.

## Where it fits

The server's group routes submit group changes through this library. They receive a saved
result or a conflict and use it to answer the request.

### Business logic

```mermaid
flowchart TD
  decision{"Edit matches saved group?"} -->|Yes| accepted["Change can proceed"]
  decision -->|No| other["Edit is refused"]
```

- An edit must still match the saved group
- A repeated request reuses its result only when the request and actor match

[Group source](src/README.md) · [Technical guide](README.robot.md)
