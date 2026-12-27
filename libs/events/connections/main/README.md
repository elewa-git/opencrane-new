# Connection records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Connection events](../README.md) › Connection records

**Connecting accounts to assistants**

Connect a tool account → **Check account and choice** → List available accounts

## What this is

A member might have a work calendar and a personal calendar on the same tool server. The
saved choice must show exactly which account they picked and which revision of it. These
checks confirm those details and the name of the stored credential, while the credential
itself stays elsewhere.

## Where it fits

These [connection events](../README.md) belong to the
[Record domain](../../../../docs/architecture/areas.md#record).
[Tools](../../../tools/accounts/README.md) supplies the change. The
[registry](../../tools/records/src/mcp-events.ts) checks its fields.
[Projections](../../../projections/connections/profiles/src/connection-profiles.ts)
reads the record when rebuilding the list of available accounts.
[Provider records](../../models/providers/src/providers.ts) use just
the secret reference check. [Personal key verification](../../../tools/credentials/registration/src/identity.ts)
checks the returned account identifier against the same rules as a saved activation.
[Personal profiles](../../../tools/credentials/profiles/README.md) require that
activation before returning a receipt for a specific credential generation.
The checks run in memory.

```mermaid
flowchart LR
  tools["Tools<br/>account changes"] -.->|check the activation| profiles["Connections<br/>accounts and choices"]
  events["Events"] -.->|validate and replay| profiles
  models["Models"] -.->|match account and selection| profiles
  views["Projections"] -.->|list saved profiles| profiles
  profiles -.->|check record IDs| ids["Fields"]
  profiles -.->|check key names| refs["Secret references"]
  providers["Providers"] -.->|check the saved reference| refs
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the member clearing their saved choice?"} -->|Yes| yesPath["Clear it without a revision"]
  decision -->|No| noPath["Save the chosen profile and its revision"]
```

- A personal profile needs a matching activation record before Tools returns a receipt for a
  specific credential generation.
- A sign-in attempt is recorded separately from a successful account change.
- The caller must check current access before using a saved choice.

## What it is responsible for

- Check how [account records](src/accounts.ts) identify an owner and revision.
- Keep [OAuth consent attempts](src/oauth.ts) separate from successful account changes.
- Require a [profile choice](src/profiles.ts) to name a revision unless the member clears it.
- Check the prefix and characters of a saved secret reference.
- Leave key storage, retrieval and permission checks to the caller.

## Processes it handles

**Connect an account.** A service records a reference such as
`secret:calendar-1`. An empty name or a name containing a space fails the check.

**Replay a choice.** A worker reads a member's saved choice and matches it
to the profile revision. The worker must check current access before use.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-connections
nice -n 10 npx vitest run tests/events/registry/test/security-rules.test.ts
nice -n 10 npx vitest run libs/models/main/test/connection-selection-fold.test.ts
```

Check a calendar account reference without fetching the key.

```ts
import { secretRefSchema } from '@opencrane/events-connections/secret-reference';

const saved = secretRefSchema.parse('secret:calendar-1');
```

## Where to read more

See the [record formats](README.robot.md), [source guide](src/README.md)
and [event catalogue](../../../../docs/architecture/events.md).
