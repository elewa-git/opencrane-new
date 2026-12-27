# Provider verification agent

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Agents](../README.md) › Provider verification agent

**Enabling a model provider**

Choose a model and agree the price → **Check permission and budget** → Send one test question

## What this is

Before enabling a model provider, an administrator may want to know that the chosen model
will answer. This agent sends one short, fixed question through Agent Gateway. The test
costs money, so the administrator must agree to the price first.

## Where it fits

Agent Gateway checks the permission and reserved budget for the attempt before it forwards
the question to the provider.

The [private launcher](../../../apps/server/src/models-main.ts) supplies this
agent to the [provider checks](../../models/main/src/admission/providers/README.md).
The checks require a signed command, admin access and a budget reservation.
The agent receives the permit for that attempt. It has no provider key.

```mermaid
flowchart LR
  launcher["Private launcher"] -.->|supplies| agent["Verification agent"]
  checks["Provider checks"] -->|authorised attempt| agent
  agent -.->|fixed question| contract["Provider protocol"]
  agent -->|one test| gateway["Agent Gateway"]
  gateway -->|check permission and hold| checks
  gateway -->|after approval| provider["Model provider"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are permission and budget confirmed?"} -->|Yes| yesPath["Forward the question"]
  decision -->|No| noPath["Stop before the provider"]
```

- A test needs a signed command, admin access and a reserved budget.
- The administrator chooses the model but cannot supply a prompt, tools or a destination.
- The agent has no provider key, and it stops an incomplete attempt before any network call.
- The agent never follows a redirect or retries on its own.
- If a reply is lost, the caller uses the saved dispatch and usage records to resolve the
  charge.
- A separate reachability check only lists models and does not send this question.

## What it is responsible for

The [agent](src/agent.ts) sends a short question. The administrator cannot supply
a prompt, tools or a destination. The [request contract](../../protocol/models/verification/src/verification.ts)
defines what the gateway can accept. Only the selected model varies.

## Processes it handles

An incomplete attempt stops before the network call. The agent never follows
a redirect or retries on its own. If a reply is lost, the caller uses the
saved dispatch and usage records to resolve the charge. A reachability check
only lists models and runs separately.

## How to run or test it

From the repository root, run the local tests with a simulated gateway.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-verification
nice -n 10 npx vitest run libs/agents/verification/test
```

The [launcher](../../../apps/server/src/models-main.ts) supplies the gateway URL and secret
store. Pass the operation itself so admission can reserve the cost before invoking it.

```ts
import { sendProviderTest } from '@opencrane/agents-verification/agent';

const verification = { secrets, gatewayUrl, sendProviderTest };
```

## Where to read more

See the [request contract](README.robot.md), [Agents](../README.md) and the
[deployment plan](../../../ARCHITECTURE.md#how-an-administrator-tests-a-provider).
