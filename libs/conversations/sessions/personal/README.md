# Personal chat setup

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Chat sessions](../README.md) › Personal chat setup

**Choosing a model and payer for a personal chat**

A member starts setting up a chat → **Available models and payers are worked out** → The member sees the usable choices

A member can keep working through the company option when only their personal model is
unavailable. They also avoid choosing a linked account that has not passed its test.

## Where it fits

The chat server calls this library during personal chat setup and when it handles a plan
choice. It gets back model access and payer choices for the member's setup.

### Business logic

```mermaid
flowchart TD
  decision{"Has the linked account passed its test?"} -->|Yes| accepted["It can be offered as a payer"]
  decision -->|No| other["It is not offered as a payer"]
```

- A grant for the organisation's model does not cover a different personal model.
- A linked account can pay only after a completed test.
- An administrative stop blocks both payment options.

[Setup and plan checks](src/README.md) · [Technical guide](README.robot.md)
