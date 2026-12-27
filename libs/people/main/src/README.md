# People source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [People and access](../../README.md) › [Main](../README.md) › People source

**Checking who may act in an organisation**

Sign in to an account → **Find the member and their access** → Continue the chat or request

Before someone can chat, spend or manage colleagues, OpenCrane needs to know which member
they are and what access they have. Keeping those decisions together means different parts
of OpenCrane can rely on the same answer.

## What it is responsible for

Keep membership decisions together while the server chooses the account
and handles the HTTP request.

## Main files

- [Effective access](effective-access/README.md) checks roles, permissions and chat participation.
- [Membership](membership/README.md) handles invitations, access reviews, roles and departures.

## How it connects

The server chooses the account and handles the web request, while Models and Conversations
use the same checks to identify members and participants.

Callers import the checks they use from the [named modules](../package.json).
The [package guide](../README.md)
shows the libraries that supply events, read tables and permission receipts.

### Business logic

- Access checks cover roles, permissions and chat participation.
- Membership code covers how people join, change role and leave.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
