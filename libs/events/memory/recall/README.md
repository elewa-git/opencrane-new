# Memory Recall

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Memory event checks](../README.md) › Memory Recall

**Giving a private assistant thread its reviewed Memory tools**

A private thread waits for its Memory tools → **Name the tools and check the Recall receipts** → The matching thread can use its reviewed tools

A member's private facts must reach the correct conversation. Matching each receipt to its
owner and thread helps keep those facts out of someone else's session.

## Where it fits

The Computer and Server both use the receipt definitions when preparing private Recall. A
checked receipt gives them the thread details needed to match the reviewed tools to the waiting
thread.

### Business logic

```mermaid
flowchart TD
  decision{"Does the receipt match and remain current?"} -->|Yes| accepted["Accept the receipt"]
  decision -->|No| other["Refuse the receipt"]
```

- Tools are supplied only for the matching private thread.
- A failure report must not disclose the private thread or its tools.

[Recall identifiers and receipts](src/README.md) · [Technical guide](README.robot.md)
