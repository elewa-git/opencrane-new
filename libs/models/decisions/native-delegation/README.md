# Delegated turn checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Delegated turn checks

**Keeping delegated work within the turn that started it**

A turn delegates work on its computer → **Check the work against the original turn and allowance** → The caller receives a checked result or a refusal

Delegated work must stay within the access and allowance of the original turn. Without this
check, a replacement computer could carry on spending under a turn it never started.

## Where it fits

The main model decision code and the refusal code use this library when handling delegated
model calls. Public native calls are currently refused, even when their details are valid.

### Business logic

```mermaid
flowchart TD
  decision{"Does a close request match the saved start?"} -->|Yes| accepted["Accept the close"]
  decision -->|No| other["Reject the close"]
```

- The original turn, its chain of delegation and current access must all be rechecked within
  one deadline.
- Saving a delegated turn does not grant permission to make calls or spend.

[Delegated turns and calls](src/README.md) · [Technical guide](README.robot.md)
