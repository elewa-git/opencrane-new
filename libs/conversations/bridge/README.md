# Preparing assistant turns

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Preparing assistant turns

**Delivering a chat message to an assistant**

A member's message and selected files are saved → **The next eligible message and its permitted uploads are chosen** → The Computer handling the chat is asked to start one turn

An assistant needs the right message and files before it can answer. Keeping the original order
means earlier questions are picked up first.

## Where it fits

The server's conversation bridge uses the input helpers to find pending work and build the
request that starts a turn. Its report handling uses the saved session to recognise routine
starts and turns that need a private process to exit.

### Business logic

```mermaid
flowchart TD
  decision{"Has this Computer acknowledged the file?"} -->|Yes| accepted["Remove the file from its queue"]
  decision -->|No| other["Keep the file available to it"]
```

- Eligible messages are taken in their original conversation order.
- Finished and budget-stopped turns are skipped, while an ordinary Stop must still reach a
  running turn.
- A turn includes only selected files that were available when the member posted.

[Turn input and reports](src/README.md) · [Technical guide](README.robot.md)
