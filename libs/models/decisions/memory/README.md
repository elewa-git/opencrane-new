# Memory access checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Memory access checks

**Using saved notes during an assistant's turn**

A turn needs saved notes → **Check the member's current rights and collect read receipts** → The caller continues with permitted notes

Access to notes can change while a conversation is under way. Without a fresh check, an
assistant could answer from a group's notes after the requester had lost access to them.

## Where it fits

Memory recall calls this package while preparing notes for a turn. It receives the checked
access context and matching receipts, then uses them to continue the read.

The package also [prepares signed Memory requests](src/memory-prepare-request.ts). Each request covers
one operation and is tied to one generation and turn. The [request types](src/memory-prepare-request.types.ts)
describe the claims and services used before private notes are loaded. Preparing a request does not
give permission to send a tool call.

### Business logic

```mermaid
flowchart TD
  decision{"Does the member still have the right to use these notes?"} -->|Yes| accepted["Notes can be used"]
  decision -->|No| other["Request refused"]
```

- Personal Memory is the default, and assistant or group notes need an ownership check and any
  required membership.
- Facts already loaded into a conversation must pass the access check again before the original
  turn deadline.

[Memory access source](src/README.md) · [Technical guide](README.robot.md)
