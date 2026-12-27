# Saving chat commands

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Saving chat commands

**Changing a conversation**

A signed-in person sends a chat command → **The command is checked against the conversation and any earlier use of its id** → The accepted change joins the conversation's event history

People resend messages when a reply is slow or a connection drops. Matching each retry to the
saved command stops one id from being reused for a different change.

## Where it fits

The server's chat routes use this library when handling chat commands. Routine preparation and
computer screenshot code also use it.

### Business logic

```mermaid
flowchart TD
  decision{"Has this command id been used?"} -->|Yes| accepted["Return the saved command if it matches, or refuse it"]
  decision -->|No| other["Check the command and append the change"]
```

- A repeated command must come from the same sender and request the same change.
- A repeated send must keep its original content, execution mode and payer.
- A command that no longer matches the conversation is refused.

[Command handling](src/README.md) · [Technical guide](README.robot.md)
