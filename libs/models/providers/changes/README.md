# Provider Lifecycle Changes

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model Provider Operations](../README.md) › Provider Lifecycle Changes

**Choosing models, reviewing a connection before retirement and turning on managed model calls**

Choose a model, review a retirement or turn on managed calls → **Check permission, current work and possible charges** → Save the change, show the review or explain the refusal

Changing a model connection can affect assistants that people already rely on. An administrator
can see which choices depend on a connection before retiring it. Checks for unfinished work
also stop managed calls being turned on while an earlier charge could still arrive.

## Where it fits

Administrators ask through the provider settings. They use the answer to confirm a saved
choice, pick a replacement model or wait for current work to finish. If a reply is lost, they
can find out whether the original change was saved.

### Business logic

```mermaid
flowchart TD
  decision{"Could earlier work still lead to a charge?"} -->|Yes| accepted["Refuse for now and leave managed calls off"]
  decision -->|No| other["Check the chosen models and turn on managed calls"]
```

- A model can be chosen only if it is supported, has not been retired by its provider and has
  passed the checks needed for that task.
- Managed calls cannot be turned on while unfinished work could still lead to a charge.

[Lifecycle change handlers](src/README.md) · [Retry recovery tests](test/README.md) · [Technical guide](README.robot.md)
