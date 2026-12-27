# Personal assistant availability and private replies

Check whether a member may use their assistant and keep private output on the current page.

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

The [session](../session/chat-session.store.ts) supplies the selected conversation, draft and turns.
The assignment store owns the signed-in member, personal assistant, role and Memory settings.
Other stores read those signals without being able to change them.
The [connection](../../connection/README.md) delivers assignment and private output changes.
The assignment store uses the [personal subscription](../../../../../libs/protocol/connection/socket/README.md)
without asking for budget figures.

## How to run or test it

Run the [configuration checks](session-configuration.spec.ts) and
[private reply checks](private-reply.spec.ts) for session changes and loss of access.
