# Conversation Admission

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Conversation Admission

**Starting an assistant turn in a conversation**

A member's message or a scheduled routine asks for a turn → **Admission checks who is asking, which thread applies and what may be spent** → The Computer starts the turn or the refusal is saved

A turn can use a member's private context and spend a budget. These checks settle both
questions before the assistant begins work.

## Where it fits

Server chat code and the Computer lifecycle library use these packages around the start of a
turn. They receive either the details needed to continue or a refusal they can match to its
cause.

## Packages

- [Turn Membership and Thread Checks](authority/README.md)
- [Turn Admission](main/README.md)
- [Recording budget refusals](refusals/README.md)
