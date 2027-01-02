# Plan offers and usage

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Personal ChatGPT plans](../README.md) › Plan offers and usage

**Offering a personal plan and honouring the member's choice**

A member has a linked account and a model to use → **This library prepares the offer and checks the selection against it** → The confirmed choice is attached to one model request

A member may sign in again after choosing a plan for a queued message. The earlier choice then
becomes invalid, so the message cannot rely on outdated consent.

## Where it fits

The plan client, account linking and Models decision code use these offer rules. They receive
an offer or a message reference that ties the choice to the right request.

### Business logic

```mermaid
flowchart TD
  decision{"Does the selection match the current offer?"} -->|Yes| accepted["Create the message reference"]
  decision -->|No| other["Do not confirm the selection"]
```

- Each choice covers one model request in one private conversation
- Displaying and confirming an offer follow the same grant and proof rules
- A usage reading must never include another member's data

[Plan source](src/README.md) · [Technical guide](README.robot.md)
