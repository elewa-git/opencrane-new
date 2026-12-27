# Safe refusal replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Safe refusal replies

**Explaining a failed decision without exposing private details**

A decision check fails → **Choose a safe reply and record the private reason** → Gateway receives the reply

People need a usable answer when a request fails, and operators need the real cause. Returning
the raw error could show a caller private details about someone's access.

## Where it fits

The decision server and the tool dispatch path use this package when a check fails. They get a
safe reply for Gateway and a fixed reason for the private log.

### Business logic

```mermaid
flowchart TD
  decision{"Is the failure temporary?"} -->|Yes| accepted["Gateway is told to wait"]
  decision -->|No| other["A safe refusal is returned"]
```

- Share an error message only when its type is marked safe for the caller.
- Check for a temporary failure before treating the result as a refusal.

[Refusal source](src/README.md) · [Model access refusal tests](test/README.md) · [Technical guide](README.robot.md)
