# Website settings

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about computers](../README.md) › Website settings

**Controlling which websites assistants may visit**

Open the current website list → **Check and save the edited list** → Use the new sequence for the next edit

## What this is

An administrator may want assistants to visit only certain public websites. These checks
read the organisation's list and confirm that an edit is complete before it is saved. Each
list carries a sequence number that shows which version the administrator was editing.

## Where it fits

The website settings screen and the administration service both use these checks, so they
agree on the list and its version.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the website list empty?"} -->|Yes| yesPath["Remove the organisation's restriction"]
  decision -->|No| noPath["Limit visits to the listed websites"]
```

- An empty list removes the organisation's restriction on public websites.
- A website list never gives an assistant permission to open a connection.
- Each edit carries a command ID and the sequence last seen, which the server compares with
  the saved one.
- The signed-in member is recorded as the author, and the server checks their administrator
  access.
- A private permission reply applies to one caller, one change and one attempt, and carries
  no cookies or website names.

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
