# Chat context

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Chat sessions](../README.md) › Chat context

**Showing a member the assistant and memory state for their chat**

A member's chat view needs its context → **Assistant visibility and memory readiness are assessed** → The view receives details suited to that member

Members do not see an assigned assistant before they have permission to use it. When private
memory is disabled, the unfinished or failed checks behind it can be explained.

## Where it fits

The chat server requests personal context for its chat routes and live context updates. It gets
back the member's context with any assistant they cannot yet use left out.

### Business logic

```mermaid
flowchart TD
  decision{"May the member use the assigned assistant?"} -->|Yes| accepted["The assistant appears in their context"]
  decision -->|No| other["The assistant stays hidden"]
```

- An assigned assistant stays hidden until the member may use it.
- Private memory stays disabled while required checks are unfinished or failed.

[Context and memory readiness](src/README.md) · [Technical guide](README.robot.md)
