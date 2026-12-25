# Member HTTP requests

Limit the size of member commands. Give invitation and directory requests
the same reply when access is refused or the service cannot confirm an outcome.

## What it is responsible for

Leave permission checks, HTTP status choices for refusals and diagnostic
logging with the route. Send only the public status and any safe reason.

## Main files

[Member requests and replies](member-http.ts) send refusals and service failures through Fastify.

## How it connects

[Invitations](../invitations/README.md) and the [directory](../directory/README.md)
use the statuses that [Protocol](../../../../../libs/protocol/people/members/README.md)
also checks for Web. These replies never write to the event store.

## How to run or test it

With [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/invitations/ apps/server/test/people/members/`.
