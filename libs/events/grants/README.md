# Resource grant events

## What this is

Check records that give or withdraw access to a shared resource.
For example, an admin can let a team use a model. When someone later
leaves the team, OpenCrane still needs to know who received the grant.

## Where it fits

Within [Events](../README.md), this package checks a saved grant in memory.
The [event registry](../main/src/mcp-events.ts) uses the same checks as
[Tools](../../tools/catalogue/src/policy/access-reads.ts) when it reads
who can use an integration. [People](../../people/main/src/membership/inventory/inventory.ts)
and [Ops](../../../apps/ops/src/departure-cleanup.ts) use them when someone leaves.

```mermaid
flowchart LR
  registry["Event registry"] -.-> grants["Resource grant checks"]
  readers["Access readers"] -.-> grants
  cleanup["Departure cleanup"] -.-> grants
  grants -.-> fields["Shared field checks"]
```

## What it is responsible for

- Distinguish [the recorded change](src/changes.ts) from the resulting grant state.
- Require the resource, its recipient and the person who gave or withdrew access.
- Distinguish a [member, a team and an assistant](src/recipients.ts).
- Read earlier revocations that recorded only the recipient’s identifier.

When a worker replays older grants, it uses the [original conversion](src/legacy-identifier.ts)
so it can find the same team receipts. New grants still require valid identifiers.

## Processes it handles

When a record is read, the [validators](src/grants.ts) check its fields.
The caller still has to match the resource and recipient to the request
and check current permission. This library opens no connections and stores no data.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-grants
nice -n 10 npx vitest run --maxWorkers=1 libs/events/main/test/registry.test.ts
```

This earlier revocation has no recipient kind.

```ts
import { grantRevokedDataSchema } from '@opencrane/events-grants';

const record = { resourceType: 'model', resourceId: 'm1', granteeId: 'team1', revokedBy: 'admin1' };
const revocation = grantRevokedDataSchema.parse(record);
```

## Where to read more

- [Field rules](README.robot.md) explains which records can omit the recipient kind.
- [Source guide](src/README.md) describes the validators and their dependencies.
- [Event catalogue](../../../docs/architecture/events.md) lists the reactions to saved grants.
