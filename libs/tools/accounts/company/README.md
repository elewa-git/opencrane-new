# Company tool accounts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool accounts](../README.md) › Company tool accounts

**Choosing and checking a shared company account**

An admin chooses whether to use a company account → **Check the admin and save the choice for this installation** → Later checks match the verified account to its private credential

A company account affects shared work, so the choice must come from a current admin and apply
to the current service. Otherwise, an old choice could be carried over to a changed connection.

## Where it fits

The server's company choice route submits an admin's decision. It receives the saved result or
a refusal, such as a conflict when the choice has already changed.

### Business logic

```mermaid
flowchart TD
  decision{"Has the saved choice already changed?"} -->|Yes| accepted["The replacement is refused"]
  decision -->|No| other["The remaining checks can continue"]
```

- Only a current admin, identified from the authenticated context, can change the company
  choice.
- A choice for an earlier registration or a different connection is refused.

[Company choice and account checks](src/README.md) · [Technical guide](README.robot.md)
