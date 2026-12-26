# Personal MCP keys

## What this is

Check and save a member’s personal key for a reviewed MCP server.
A member can replace an expired key without giving the assistant the key
or granting access to a new tool.

## Where it fits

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
