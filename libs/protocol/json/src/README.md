# Checking decoded message values

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Extra JSON fields](../README.md) › Checking decoded message values

**Reading messages from a newer version**

Decode the incoming message → **Check values and keep every key** → Registry selects the event check

A message can carry details that the current screen does not use. This check looks through
those details and keeps the sender's own keys, so the next check sees the complete message.

## What it is responsible for

Walk values iteratively, track the containers currently being visited and reject cycles.

## Main files

[message-json.ts](message-json.ts) supplies the validator for extra message fields.

## How it connects

Socket messages use this check in memory before the event registry chooses the validator for
a particular event.

[Socket messages](../../connection/socket/src/messages.ts) use this in-memory check before the
registry selects the validator for a particular event.

### Business logic

```mermaid
flowchart TD
  decision{"Does a list or object contain itself?"} -->|Yes| yesPath["Reject the value"]
  decision -->|No| noPath["Continue checking"]
```

- Every nested value must be suitable for a JSON message.
- A list or object that leads back to itself is rejected.
- The sender's own keys remain available to the next check.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-json` from the repository root.
