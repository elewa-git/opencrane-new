# Personal plan linking and replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Personal ChatGPT plans](../README.md) › Personal plan linking and replies

**Connecting a member's plan and using it for an approved turn**

A member starts sign-in or an approved turn selects their plan → **This library manages the link or reads the provider's reply** → The caller receives a safe status or a completed reply

A member needs to know whether their account is connected and to receive only finished answers.
Holding text until completion prevents a partial reply from being treated as a full one.

## Where it fits

The Models launch route in Server creates the link and its grants from files. The resulting
operations report connection status, handle sign-in and support personal plan replies.

### Business logic

```mermaid
flowchart TD
  decision{"Has the model confirmed completion?"} -->|Yes| accepted["Release checked text and tool calls"]
  decision -->|No| other["Keep the content inside Models"]
```

- Only the latest sign-in attempt can redirect the member
- Approval for one message does not carry over to a later one
- A completed tool request does not grant access to the tool

[Linking source](src/README.md) · [Technical guide](README.robot.md)
