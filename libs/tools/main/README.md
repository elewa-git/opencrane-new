# Tools and accounts

## What this is

Prepare tool accounts for a chat and renew personal access.
An admin can review what an external service offers before an assistant uses it.
A member may also need to connect their own account. If that account needs
attention, the assistant can still use tools from other servers.

## Where it fits

This package still supplies [Accounts](../accounts/README.md) operations.
Server and Ops import [Catalogue](../catalogue/README.md) operations directly
from the modules that own them. The [chat routes](../../../apps/server/src/chat/approvals.ts)
read the outcome of an approved call directly from [Approvals](../approvals/README.md).
The [gateway](../../../apps/agent-gateway/src/discovery/install-worker.ts)
requests descriptions from remote tool servers and uses the
[catalogue parser](../discovery/README.md) directly to check the replies.
The [startup credential reader](../credentials/startup/README.md) checks whether a hosted tool requires a lasting secret.
The [Ops worker](../../../apps/ops/src/worker.ts)
prepares gateway settings after an admin publishes a reviewed list. It also runs
[cleanup](../accounts/src/connection-cleanup.ts) when a member replaces or removes a key.
The [budget leader](../../../apps/server/src/models-main.ts) uses Agent Gateway’s
[remote monitor](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) to keep
that list current. Tools delivers the latest gateway settings.
The [AI gateway](../../../GLOSSARY.md#agentgateway-ai-gateway) routes the assistant's calls.

The publication and requested gateway settings are events in NATS JetStream.
A PostgreSQL lock keeps preparation and [delivery](../catalogue/src/gateway/README.md)
in order. [Models](../../models/README.md) checks permission for each call.

```mermaid
flowchart LR
  server["apps/server<br/>catalogue, chat and approvals"] -.-> tools["libs/tools/main"]
  server -.->|checks replies| catalogue["libs/tools/catalogue"]
  ops["apps/ops<br/>publication and cleanup"] -.-> tools
  ops -.-> catalogue
  tools -.-> accounts["libs/tools/accounts"]
  server -.-> approvals["libs/tools/approvals"]
  catalogue -.-> models["libs/models<br/>connections and gateway"]
  catalogue -->|locks gateway updates| db["PostgreSQL<br/>shared database"]
  accounts -->|locks profiles| db
```

## What it is responsible for

- Ask Secrets to remove an old personal key only when the saved profile proves it is safe.
- Renew a selected account before use and disconnect it when its owner asks.
- Record an admin’s choice about company accounts for this installation.
- Define which account and session details Server can keep in the consent cookie.
- Record a sign-in request before returning its link.
- Check a sign-in reply and recover a saved account before attempting a new exchange.
- Save the member’s account choice only after confirming the account.
- Check access before saving a member’s personal tool key.
- Record a sign-in settings change so routines can wait for the new settings.
- List only the signed-in member’s saved personal profiles.
- Check which profile details a member or administrator can see.
- Find the original saved result of an account change.
- Show which eligible tools still need a connection or the member’s consent.
- Prepare each personal account separately before a chat turn starts.
- Check that a saved company profile still matches its credential in Secrets.

## Processes it handles

1. **A member connects a tool.** Server checks the saved sign-in request before
   exchanging a code. The [account list](../accounts/README.md) only shows the
   connections that belong to that member.
2. **A member sends a chat message.** The [chat bridge](../../../apps/server/src/chat/bridge-conversation.ts)
   asks Tools to prepare personal accounts. A failed renewal removes that server
   from this turn's list before the bridge checks which other tools are allowed.

## How to run or test it

Run these commands from the repository root. The gateway test needs
[local NATS and a disposable PostgreSQL database](../catalogue/README.robot.md#gateway-preparation).

```sh
nice -n 10 npm run typecheck -w libs/tools/main
nice -n 10 npx vitest run apps/server/test/tools/catalogue/inventory.test.ts apps/server/test/bridge-turn-tools.test.ts
nice -n 10 npx vitest run apps/ops/test/gateway/gateway-configuration.test.ts
```

Check the saved details before continuing a member's OAuth sign-in.

```ts
import { personalOAuthHandoffSchema } from '@opencrane/tools';

export function canResumeSignIn(fields: object)
{
  const handoff = personalOAuthHandoffSchema.safeParse(fields);
  return handoff.success && !handoff.data.cancelled;
}
```

## Where to read more

- [Tools and accounts](../README.md) describes the domain and its packages.
- [Application responsibilities](../../../ARCHITECTURE.md#application-responsibilities) explains where requests and jobs run.
- [Why the gateway routes calls](../../../docs/adr/0002-gateway-agentgateway.md) explains the gateway choice.
- [Operations and limits](README.robot.md) cover discovery, publication and renewal.
- [Catalogue code](../catalogue/src/README.md) and [account code](../accounts/src/README.md) show the callers.
