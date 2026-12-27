# Personal MCP keys

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Personal MCP keys

**Connecting a personal tool account**

Admin approves the tool → **Member's key is checked and saved** → Member selects the account

## What this is

Some tools need a key that belongs to one person, and keys expire. When a member enters a
new key, it is checked against the real account before being saved. The assistant never sees
the key, and the member gains no new tools.

## Where it fits

The Server passes in the signed-in member and chosen profile, then this package returns a
verified account that the connection record can refer to.

The [Server route](../../../../apps/server/src/integrations/personal/personal-key-routes.ts)
identifies the signed-in member and the selected profile. This package coordinates
the checks for a new key. [Registration](../registration/README.md) identifies
the approved tool. The [account service](../../accounts/README.md) lists
profiles. At call time the [remote adapter](../../remote/README.md) attaches the
credential to an approved request.

```mermaid
flowchart LR
  server["Server"] -->|member and profile| save["Personal key save"]
  save -->|check grant| model["Connection checks"]
  save -->|find reviewed tool| review["Connection registration"]
  save -->|verify candidate over mutual TLS| gateway["Agent Gateway"]
  gateway -->|checked subject| save
  save -->|verified key| custody["Secret store"]
  save -->|verified account and reference| command["Connection command"]
  command -->|one conditional append| log["Silo event log"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Account verified and access still granted?"} -->|Yes| yesPath["Save the key and record the account"]
  decision -->|No| noPath["Replacement never becomes active"]
```

- The member's access is confirmed before the key is checked and again before the saved
  reference is recorded.
- The account check uses a reviewed, read-only tool that is free to call.
- An invalid key stays out of the secret store.
- If the account cannot be verified or the member loses access during a key change, the
  replacement never becomes active.
- Saving a key leaves the assistant's current choice alone, so the member still has to
  select the account.

## What it is responsible for

- Confirm access before asking [Agent Gateway](../../../../apps/agent-gateway/README.md)
  which account owns the key. Its verification agent requests the reviewed tool.
- Keep an invalid key out of the secret store.
- Recheck the grant before recording a reference to the verified key.

[Secrets](../../../secrets/README.md) stores the private value. PostgreSQL
coordinates writers to the same profile. The event log determines which
credential is active. Saving a key never selects it for an assistant.

## Processes it handles

**A member connects an account.** The request identifies the current connection
and a profile. The identity tool must be read-only, reviewed and free to call.
If the check succeeds, the connection command records the verified account.

**A member rotates a key.** The writer checks the previous generation.
If the account cannot be verified or the member loses access, the replacement
never becomes active.

## How to run or test it

The route passes the current member and an already parsed submission.

```ts
import { savePersonalKey } from '@opencrane/tools-credentials-personal/save';

const saved = await savePersonalKey(store, binding, memberId, dependencies, submission);
```

From the repository root, use the [Server fixtures](../../../../apps/server/test/README.md)
for PostgreSQL, NATS and OpenFGA. The tests supply a local MCP.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-credentials-personal
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/connections/credentials
```

## Where to read more

See [Tool credentials](../README.md), the [source guide](src/README.md),
[save contract](README.robot.md),
[member API](../../../../docs/api/personal-keys.md) and
[Gateway verification](../../../../ARCHITECTURE.md#who-sets-a-personal-mcp-key-and-who-uses-it).
