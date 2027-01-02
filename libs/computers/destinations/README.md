# Web destinations for assistants

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Computers](../README.md) › Web destinations for assistants

**Choosing where assistants may browse**

Admin opens web settings → **Allowed sites are checked and saved** → Gateway checks each connection

## What this is

An organisation may want its assistants to visit only certain sites, such as its own help
centre. Owners and admins use this list to set that limit. The gateway then checks each
connection an assistant makes.

## Where it fits

This part of [Computers](../README.md) runs inside Server and Admin API. The
[settings route](../../admin/permissions/src/egress/domains.ts) passes the member
and the organisation’s settings to [these operations](src/allowed-websites.ts).
[People](../../people/README.md) checks current membership and permissions.
[Isolation](../../isolation/network/egress/src/egress-domains.ts) reads the latest
saved list from the event log in NATS JetStream.
The [Admin API tests](../../../apps/admin-api/test/README.md) also require
Agent Gateway to confirm the same admin rights through Approver.
The installed hosts still check access locally.

```mermaid
flowchart LR
  server["libs/admin/permissions<br/>web settings requests"] -.-> domains["libs/computers/destinations<br/>allowed web domains"]
  domains -->|confirm admin access in tests| gateway["Agent Gateway"]
  domains -.-> people["libs/people<br/>current admin access"]
  domains -.-> authz["libs/authz<br/>final permission check"]
  domains -.-> isolation["libs/isolation<br/>saved policy reader"]
  domains -.->|save a checked event| log["libs/event-store<br/>NATS JetStream history"]
  domains -.-> models["libs/models<br/>settings conflict error"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the admin editing the latest list?"} -->|Yes| yesPath["Check permission again before saving"]
  decision -->|No| noPath["Report a conflict and ask for a reload"]
```

- Only a current owner or admin of the installation may read or change the list, and
  permission is checked again before saving.
- An empty list removes the restriction to named sites, while the gateway continues checking
  connections.

## What it is responsible for

- Check that the caller is still an owner or admin in this installation.
- Read the domain names and the position of the last saved change.
- Check that an edit still applies and save it as a single event.
- Identify a repeated save so a lost response does not cause a second change.

## Processes it handles

**An admin adds the help centre.** Server checks the session and the browser
that sent the request. This package checks the name and the current list,
checks permission again before saving and returns the new list and position.

**Two admins change the list.** The second admin tries to save an older copy.
Server reports a conflict so they can reload before deciding what to change.

## How to run or test it

Run from the repository root with Docker and the
[NATS test server](../../../scripts/fetch-nats.sh) available. The
[route tests](../../../apps/server/test/tools/access/egress-domains.test.ts) use OpenFGA
and a temporary PostgreSQL database to check access.

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-destinations
nice -n 10 npx vitest run apps/server/test/tools/access/egress-domains.test.ts
```

The route supplies the installation, event store and permission settings
in `options`. Read the saved list as the signed-in member.

```ts
import { readDomains } from '@opencrane/computers-destinations';

const { domains, sequence } = await readDomains(options, memberId);
```

## Where to read more

- [The settings contract](README.robot.md) explains retries and stale edits.
- [Admin](../../admin/permissions/src/egress/README.md) handles the browser requests.
- [Why NATS JetStream holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md)
  explains where the settings survive a restart.
- [Computers in the architecture](../../../docs/architecture/areas.md#computers)
  places web destinations alongside computer lifecycle and viewing.
