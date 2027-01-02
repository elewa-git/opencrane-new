# Ask a member to approve a tool call

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Ask a member to approve a tool call

**Getting consent before a tool acts**

A tool call is held for approval → **Show the request, verify the member and record their decision** → An approved call can use its permit once

People need to know what they are agreeing to. If a missing target went unflagged, a member
could approve a message without noticing that it had no recipient.

## Where it fits

Chat approval handling, routine approval expiry and model decisions use this package. They get
back approval cards or the state of a request, then show it, close it or continue the held
call.

### Business logic

```mermaid
flowchart TD
  decision{"Did the member approve?"} -->|Yes| accepted["Record the decision and permit one use"]
  decision -->|No| other["Record the refusal and keep the call held back"]
```

- Only the member who can approve the request may decide it.
- A retry cannot reopen an approval that has ended.

[Approval handling](src/README.md) · [Technical guide](README.robot.md)
