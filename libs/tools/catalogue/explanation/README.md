# Tool access explanations

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool catalogue](../README.md) › Tool access explanations

**Finding out why a member can or cannot use a tool**

Someone asks about a member's tool access → **Viewer, grants and policy are checked** → Server receives the permitted explanation

A member who cannot use a reviewed tool needs to know whether a grant is missing or a check
could not finish. Without that detail, an administrator may try to fix the wrong thing.

## Where it fits

Server calls this package from its access explanation and member inventory routes. It gets back
the tool details the viewer may see, or an inventory with tool explanations added.

### Business logic

```mermaid
flowchart TD
  decision{"Is the grant evidence complete?"} -->|Yes| accepted["Missing access can be reported"]
  decision -->|No| other["The check is reported as unfinished"]
```

- Only an active admin may read another member's permissions.
- Check the viewer before reading private tool rules, even when the tool ID is a guess.

[Explanation source](src/README.md) · [Technical guide](README.robot.md)
