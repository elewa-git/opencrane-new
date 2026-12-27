# Member HTTP requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Members](../README.md) › Member HTTP requests

**Managing people in an organisation**

Manager submits a request → **Return a consistent reply** → Browser shows the outcome

When OpenCrane refuses an invitation or cannot confirm a change to a member, the person who
asked needs a clear answer. These shared helpers limit the size of member requests and give
the invitation and directory areas the same form of reply when something fails.

## What it is responsible for

Leave permission checks, HTTP status choices for refusals and diagnostic
logging with the route. Send only the public status and any safe reason.

## Main files

[Member requests and replies](member-http.ts) send refusals and service failures through Fastify.

## How it connects

The invitation and directory routes choose the status and handle permission checks, then use
these helpers to send the public reply.

[Invitations](../invitations/README.md) and the [directory](../directory/README.md)
use the statuses that [Protocol](../../../../../libs/protocol/people/members/README.md)
also checks for Web. These replies never write to the event store.

### Business logic

- Failure replies include only the public status and any safe reason.
- Sending a reply never records a change in the event store.

## How to run or test it

With [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/ apps/server/test/people/members/`.
