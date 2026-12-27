# Permission service settings

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Authz](../README.md) › Permission service settings

**Checking permission store settings**

Application supplies its settings → **Check all four values** → Return the store details

## What this is

Two OpenCrane installations can share one OpenFGA server while keeping their access rules in
separate stores. The server address alone therefore does not show which rules a private
service should use. Before the service accepts requests, this package checks the address,
silo name, store identifier and model identifier, then returns them together.

## Where it fits

[Approver](../../../apps/approver/README.md) and the isolated
[Budget process](../../../apps/budget/src/command-main.ts) supply their
settings before opening a listener. This [Authz](../README.md) package checks the values
in memory. The [permission client](../main/src/client.ts) uses the result
when it asks OpenFGA a question.

```mermaid
flowchart LR
  app["Private service"] -.-> settings["Permission settings"]
  settings -.-> records["Shared record identifiers"]
  app -.-> client["Permission client"]
  client -->|Checks access| store["OpenFGA"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are all four settings valid?"} -->|Yes| yesPath["Return the store details to the application"]
  decision -->|No| noPath["The application stops before accepting requests"]
```

- The service address must not contain credentials, a path, a query or a fragment.
- Valid settings do not prove that OpenFGA is running or that a caller has permission.
- The application remains responsible for reading files, making connections and deciding
  access.

<details>
<summary>Technical details</summary>

Check which silo, permission store and model a private service should use.
An address alone is not enough. Two installations can use the same
[OpenFGA](../../../GLOSSARY.md#openfga-permissions-service) service and keep
their access rules in different stores.

</details>

## What it is responsible for

- Require a service address without credentials, a path, a query or a fragment.
- Check the silo name and both OpenFGA identifiers.
- Leave file access, connections and access decisions to the caller.

## Processes it handles

An application reads its environment. The [settings reader](src/permissions.ts)
asks for four values and returns one binding, the details needed to select
the right model and store. A bad value stops startup. A valid result does
not prove that the service is running or that a caller has permission.

## How to run or test it

Run from the repository root. No database or running service is required.

```sh
nice -n 10 npm run typecheck -w @opencrane/authz-settings
nice -n 10 npx vitest run libs/authz/settings/test
```

Pass the application's setting reader to the shared check.

```ts
import { permissions } from '@opencrane/authz-settings';

function required(env: NodeJS.ProcessEnv, name: string)
{
  const value = env[name];
  if (!value || value.trim() !== value)
    throw new Error(name);
  return value;
}

const binding = permissions(process.env, required);
```

## Where to read more

See the [four settings](README.robot.md), [source guide](src/README.md),
[test cases](test/README.md) and [permission checks](../main/README.md).
