# Personal connection profiles

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Connection projections](../README.md) › Personal connection profiles

**Choosing a saved tool account**

Connect a personal account → **Record its list position** → Show its current status

## What this is

Someone who connects a work account and then a personal one expects to find them in the same
order next time. This index remembers when each profile first appeared, even if its key is
later replaced. It holds identifiers and positions, and keeps no credentials.

## Where it fits

The catalogue worker supplies each saved event, then the account reader takes a page of
identifiers and checks history and membership before returning it.

Within [Projections](../../README.md), [Ops](../../../../apps/ops/src/projector/README.md)
runs this index beside the tool catalogue. The worker supplies a database
transaction and an event from the log. The projection keeps no credential.
[Tools](../../../tools/accounts/README.md) reads a page of identifiers and
checks current history and membership before returning it.

```mermaid
flowchart LR
  Log["Event log"] -->|saved changes| Ops["Catalogue worker"]
  Ops -->|one event| Index["Profile index"]
  Index -.->|check personal activation| Events["Connection records"]
  Index -->|first position and identifiers| DB["PostgreSQL"]
  DB -->|page of profiles| Tools["Account reader"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the activation match its profile?"} -->|Yes| yesPath["Keep its earliest position"]
  decision -->|No| noPath["Leave it out of the list"]
```

- A personal activation counts only when it appears in the history of the matching profile.
- The earliest position is kept for each installation, member, server and profile, so a
  repeated event cannot move an entry.
- A revoked profile stays in the index so the member can still see that the account is
  unavailable.
- During a rebuild, the worker drops the table and prepares it again from saved events.

## What it is responsible for

- Accept a personal activation only on the matching profile stream.
- Keep the earliest position for each silo, member, server and profile.
- Prepare and drop the table when the worker rebuilds this projection.

## Processes it handles

The worker reads the first creation and saves the profile's position.
Repeating that event cannot move the entry. A later revocation leaves
the profile visible so the member can still see that the account is unavailable.
The account reader obtains that status from the saved history.

## How to run or test it

Run the in-memory PostgreSQL test from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/projections-connections-profiles
nice -n 10 npx vitest run --maxWorkers=1 libs/projections/connections/profiles/test
```

Pass the projection to the existing worker.

```ts
import { connectionProfiles } from '@opencrane/projections-connections-profiles';
import type { ProjectionRunner } from '@opencrane/projections/runner';

async function updateProfiles(runner: ProjectionRunner)
{
  await runner.initialise(connectionProfiles);
  await runner.run(connectionProfiles);
}
```

## Where to read more

- [Source](src/README.md) explains which records enter the table.
- [Tests](test/README.md) cover replay, duplicates and silo boundaries.
- [Storage contract](README.robot.md) lists the columns and the worker checkpoint.
