# Personal account verification agent

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Agents](../../README.md) › [Personal agents](../README.md) › Personal account verification agent

**Connecting a personal account**

Gateway authorises the check → **Agent asks whose account it is** → Return the account identifier

## What this is

A member who supplies a key for an outside tool needs to know which account that key opens.
This agent asks a reviewed, read-only identity tool and returns the account identifier.
Agent Gateway makes the outside call, so the agent never sees the key.

## Where it fits

Agent Gateway gives the agent one operation to call and checks the tool's reply before the
agent returns the account identifier.

This [personal agent](../README.md) runs after
[Agent Gateway](../../../../apps/agent-gateway/README.md) authorises the connection
and checks the reviewed tool. It needs no Computer, model, database or separate
service. Gateway owns the address and credential. Its callback checks the
response against the request before returning the verified subject.

```mermaid
flowchart LR
  gateway["Agent Gateway"] -->|authorised name| agent["Verification agent"]
  agent -->|tool name and empty arguments| callback["Gateway callback"]
  callback -->|authenticated call| tool["Identity tool"]
  callback -->|verified subject| agent
  agent -->|account identifier| gateway
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the account identifier valid?"} -->|Yes| yesPath["Return it to the caller"]
  decision -->|No| noPath["End this attempt"]
```

- Agent Gateway authorises the connection and checks the reviewed tool before the agent
  runs.
- Agent Gateway chooses the destination and uses the member's key to sign in.
- Each check uses a new request with empty arguments, and that request cannot be changed.
- The agent calls the supplied operation once, and a refusal or malformed reply ends that
  attempt.
- The caller decides whether another attempt may start.

## What it is responsible for

Check the [tool name](../../../protocol/tools/requests/src/name.ts), create a
fresh request that cannot be changed and return only a valid
[account identifier](../../../events/connections/main/src/accounts.ts).
The agent cannot select a different destination or obtain the member’s key.

## Processes it handles

When a member supplies a key, Gateway can authorise a check of the reviewed,
read-only identity tool. The agent asks once. A refusal or malformed reply ends
that attempt. The caller decides whether another attempt may start.

## How to run or test it

From the repository root, use the local tests. They supply a callback and make
no network requests.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-verification
nice -n 10 npx vitest run --maxWorkers=1 libs/agents/personal/verification/test
```

After authorisation, supply the reviewed tool name and the Gateway operation
bound to that account.

```ts
import { requestIdentity } from '@opencrane/agents-personal-verification/check';
import type { IdentityGateway } from '@opencrane/agents-personal-verification/check.types';

function verifyAccount(reviewedName: string, gateway: IdentityGateway)
{
  return requestIdentity(reviewedName, gateway);
}
```

## Where to read more

See the [callback contract](README.robot.md), [source](src/README.md)
and [tests](test/README.md). The [provider agent](../../verification/README.md)
handles paid model verification for administrators.
