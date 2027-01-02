# Side conversations

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Side conversations

**Branching a focused side conversation from a parent chat message and sharing a verified answer back**

A member picks a parent message → **Side chat setup, turn gating and answer sharing run** → A reviewed answer reaches the parent chat

Members can explore a question off the main thread with explicit audience, allowance and answer
controls. Without these shared safeguards, interrupted starts could run twice or an unapproved
reply could enter the parent chat.

## Where it fits

Server chat routes, turn bridges, routine preparation, background repair handlers and computer
lifecycle code call these libraries to check and record each stage. Returned stage states,
signed receipts and saved events guide whether work continues, waits or stops.

## Packages

- [Side conversation answer publication](publication/README.md)
- [Side conversation hold and recovery](recovery/README.md)
- [Side conversation requests and activation](requests/README.md)
