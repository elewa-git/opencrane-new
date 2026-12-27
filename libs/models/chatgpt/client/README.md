# Personal plan client

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Personal ChatGPT plans](../README.md) › Personal plan client

**Checking and confirming a member's plan from Server**

A member manages their plan or sends a private message → **The client signs the command and checks the reply** → Server returns the account result or continues with the confirmed offer

A message should use the plan its sender selected. If the offer cannot be checked, the message
must not be sent.

## Where it fits

Server's chat routes, its personal plan provider and the personal chat session use this client.
They receive a checked account result, the current offer or a confirmation for one message.

### Business logic

```mermaid
flowchart TD
  decision{"Can the offer be confirmed?"} -->|Yes| accepted["Bind it to this message"]
  decision -->|No| other["Do not send the message"]
```

- Reading an offer does not charge the member
- A confirmed offer belongs to a single message
- Only a sign-in request may return a redirect

[Client source](src/README.md) · [Technical guide](README.robot.md)
