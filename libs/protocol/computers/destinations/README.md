# Website settings

## What this is

Check the organisation’s website list before an administrator saves it or reads it back.
An empty list removes the organisation's restriction on public websites.
It does not grant an assistant permission to open a connection.

## Where it fits

This [Protocol](../../README.md) package defines the messages shared by the
[Web settings store](../../../../apps/web/state/tools/access/web/web-domains.store.ts)
and the [Admin API](../../../admin/permissions/src/egress/domains.ts).
Its checks run in memory. [Computers](../../../computers/destinations/README.md)
checks the administrator's access, compares the saved sequence and submits
the change to Event Store.

```mermaid
flowchart LR
  web["Web<br/>website settings"] -->|HTTP| admin["Admin API<br/>permission settings"]
  web -.-> protocol["Protocol<br/>list and sequence"]
  admin -.-> protocol
  admin -->|checks the list| commands["Computers<br/>read or save a list"]
  commands -.-> protocol
  gateway["Agent Gateway"] -.->|Checks a private request| protocol
  approver["Approver"] -.->|Returns checked positions| protocol
  protocol -.-> events["Egress<br/>public website checks"]
  commands -->|appends a change| store["Event Store<br/>saved policy"]
```

## What it is responsible for

- Check the command id, expected sequence and list of websites.
- Check the returned list and its current sequence.
- Bind a private permission reply to the caller, the change and one attempt.
  The [private checks](src/approval.ts) carry no cookies or website names.
- Reuse the host rules that apply to [saved changes](../../../events/egress/README.md).

## Processes it handles

An administrator opens the settings and sees a list at sequence 12.
Web sends the next change with that sequence and a command id. The server
uses the signed-in member as the author. A successful reply includes the
sequence to send with the next edit.

## How to run or test it

Run these commands from the root. The component test supplies its own HTTP responses.

```sh
nice -n 10 npx vitest run libs/protocol/computers/destinations/test
nice -n 10 npm run typecheck -w @opencrane/protocol-computers-destinations
nice -n 10 npm run test -w @opencrane/web -- --watch=false --include=src/app/features/tools/integrations/web/web-domains.component.spec.ts
```

For example, read the initial settings before a first update.

```ts
import { egressDomainsStateSchema } from '@opencrane/protocol-computers-destinations';

const settings = egressDomainsStateSchema.parse({ domains: [], sequence: 0 });
```

## Where to read more

See the [message format](README.robot.md), [source guide](src/README.md)
and [Computer message guide](../README.md).
