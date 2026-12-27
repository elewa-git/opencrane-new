# Personal assistant availability and private replies

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Personal assistant availability and private replies

**Using a personal assistant**

Select a plan → **Check the assistant is available** → Send and read privately

Before sending a message, a member needs to know whether their assistant and chosen plan can
be used. This part checks both and keeps private output on the current page only.

## What it is responsible for

Track a new assignment and check the active plan before sending.
Drop a private reply when the session closes, the member stops it or access changes.

## Main files

The [assignment](personal-assignment.store.ts) tracks the current member and selected plan.
The [assignment choices](personal-assignment.types.ts) explain a refused plan or disabled Memory
using the same values as the incoming chat contract. The [setup choices](../../../src/app/core/chat/README.md)
identify which account or service needs attention.
The [private reply](private-reply.store.ts) holds the current assistant output for this visit.

## How it connects

The assistant session uses the result to offer sending or show which account or service
needs attention. Server still makes its own permission checks.

The [session](../session/chat-session.store.ts) supplies the selected conversation, draft and turns.
The assignment store owns the signed-in member, personal assistant, role and Memory settings.
Other stores read those signals without being able to change them.
The [connection](../../connection/README.md) delivers assignment and private output changes.
The assignment store uses the [personal subscription](../../../../../libs/protocol/connection/socket/README.md)
without asking for budget figures.

### Business logic

```mermaid
flowchart TD
  decision{"May the member use this plan?"} -->|Yes| yesPath["Continue with the other checks"]
  decision -->|No| noPath["Explain the refusal"]
```

- The active plan is checked before each send.
- A refused plan and disabled Memory each have their own explanation.
- A private reply is dropped when the session closes, the member stops it or access changes.

## How to run or test it

Run the [configuration checks](session-configuration.spec.ts) and
[private reply checks](private-reply.spec.ts) for session changes and loss of access.
