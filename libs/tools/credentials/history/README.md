# Personal tool history

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Personal tool history

**Finding a member's latest account choice**

Receive saved account changes → **Rebuild the member's latest choice** → Let the caller check access

## What this is

Members replace keys, renew sign-ins and sometimes clear their choice of account. Messages
about those changes can arrive late or more than once. Replaying the saved events in order
shows which profile the member last chose.

## Where it fits

Models, Accounts and Server supply the events, then use the rebuilt profile to check
replacements, manage renewals or show key settings.

[Models](../bearer/src/bearer-connections.ts) checks a replacement
against earlier changes before saving a new reference.
[Accounts](../../accounts/README.md) uses the same history when showing a
member their profile, renewing a token or removing an old credential.
[Server](../../../../apps/server/src/integrations/personal/personal-key-routes.ts)
uses the saved choice when the member opens their key settings.

```mermaid
flowchart LR
  models["Models"] -->|checks the earlier generation| history["Personal tool history"]
  accounts["Accounts"] -->|rebuilds one profile| history
  server["Server"] -->|reads a member's choice| history
  history -->|checks recorded fields| events["Connection events"]
  history -->|compares verified accounts| profiles["Personal profiles"]
  history -->|checks renewal order| oauth["OAuth checks"]
  history -->|uses profile states| protocol["Personal connection contract"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the change follow the current profile?"} -->|Yes| yesPath["Apply it to the history"]
  decision -->|No| noPath["Keep the current profile"]
```

- Records for a different member or tool server are rejected.
- Once a choice is cleared, only a new selection made at the current position can take
  effect.
- A replacement key must belong to the same verified account and registered address to keep
  the original choice.
- A late renewal cannot restore an old credential, and a closed operation cannot replace an
  active credential.
- Callers must still check current access because rebuilding history does not decide whether
  a tool may use the profile.

## What it is responsible for

- Verify who made a choice and reject records for a different member or tool server.
- Check the owner, profile and recorded position of each saved generation.
- Require a sign-in to match the original request and exchange.
- Keep a closed operation from later replacing an active credential.

Callers supply events in stream order. They read the log, check current
access and decide whether a particular tool may use the profile. Rebuilding
history leaves credentials in storage and makes no provider requests.

## Processes it handles

**A member clears a choice.** Ignore older choices that arrive again. Only
a new selection made at the current position can take effect.

**A member replaces a key.** Check the same account and registered address.
A different verified account cannot inherit the original choice.

**A renewal arrives late.** Compare its generation and saved claim with the
profile it would update. A stale reply cannot restore an old credential.

## How to run or test it

An empty history has no saved profile. No external service is needed to
check that result.

```ts
import { foldConnection } from '@opencrane/tools-credentials-history/personal';

const profile = foldConnection([]);
```

Use the [Models test services](../../../models/main/README.robot.md#run-and-test)
for the rotation and sign-in tests.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/history
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/history/test
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/credential-custody/test/bearer-connections.test.ts
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/account-selection/test/oauth-selection.test.ts
```

## Where to read more

See [Tool credentials](../README.md), [source files](src/README.md),
[replay rules](README.robot.md), [examples](test/README.md) and [OAuth checks](../oauth/README.md).
