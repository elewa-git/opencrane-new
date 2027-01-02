# Tool approval history

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Tool approval history

**Reviewing a request to use a tool**

Approval events are saved in order → **This package rebuilds the visible approval record** → The caller uses the current record

A person reviewing a tool request needs to see what was asked and what has happened since.
Reading events out of order could show a cancelled approval as if it were still open.

## Where it fits

The approvals code in Models and the original call status check in the tool approvals library
both import this package. They receive a readable record built from the saved events.

### Business logic

- The request is read first, followed by decisions, uses and cancellations in stream order.
- Times appear in UTC with the fractional seconds from the original event.

[Approval record source](src/README.md) · [Approval time tests](test/README.md) · [Technical guide](README.robot.md)
