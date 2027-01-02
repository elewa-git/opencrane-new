# Turn history and replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation history](../README.md) › Turn history and replies

**Giving a computer the right history and matching its private reply**

A conversation turn is admitted → **This package selects permitted history and prepares the reply** → The server returns the turn's input or checks its private output

A computer needs enough history to answer without receiving messages outside the saved
session's limits. Recognising a repeated start also prevents the same private message from
being delivered twice.

## Where it fits

The server's turn credential code uses the selected history and prepared input when a turn
starts. Its live private output code uses the reply checks to match output to the admitted
turn.

### Business logic

```mermaid
flowchart TD
  decision{"Is this a repeated start?"} -->|Yes| accepted["Do not deliver private input again"]
  decision -->|No| other["Prepare input for the first start"]
```

- The saved session determines which history a turn may use, including on a retry.
- A private reply must match the original admitted turn and its one recorded reply before the
  reader is checked.

[Replies source](src/README.md) · [Technical guide](README.robot.md)
