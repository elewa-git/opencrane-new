# Requester, payer and plan checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Requester, payer and plan checks

**Approving a model call for a conversation turn**

The turn token has been verified → **Match the requester, payer, model and any saved plan step** → The model decision continues with the checked details

A model call costs money, so the payer must be the one recorded for the turn. Without this
check, a group could be charged for a call that belongs on someone's personal plan.

## Where it fits

The main model decision code uses this library to obtain the checked requester, payer and model
choice. The outgoing access library also uses its checks.

### Business logic

```mermaid
flowchart TD
  decision{"Did the finished personal plan request ask for tools?"} -->|Yes| accepted["Allow one further step once every call has its result"]
  decision -->|No| other["Allow no further step"]
```

- Only the owner's private chat may use a personal subscription.
- A second confirmation or a missing message cannot change a recorded payer.

[Payer and step checks](src/README.md) · [Technical guide](README.robot.md)
