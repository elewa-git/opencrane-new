# Tools and accounts

## What this is

Discover remote tools, prepare gateway settings and renew personal tool access.
An admin can review what an external service offers before an assistant uses it.
A member may also need to connect their own account. If that account needs
attention, the assistant can still use tools from other servers.

## Where it fits

This package exposes [Catalogue](../catalogue/README.md) and
[Accounts](../accounts/README.md) operations. The [chat routes](../../../apps/server/src/chat/approvals.ts)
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
  tools -.-> catalogue
  tools -.-> accounts["libs/tools/accounts"]
  server -.-> approvals["libs/tools/approvals"]
  catalogue -.-> models["libs/models<br/>connections and gateway"]
  catalogue -->|locks gateway updates| db["PostgreSQL<br/>shared database"]
  accounts -->|locks profiles| db
```

## What it is responsible for

- Ask Secrets to remove an old personal key only when the saved profile proves it is safe.
- Record a remote service once per silo and show its discovery result.
- Register a hosted tool and show the decision for its current image.
- Check hosted images against the operator’s trust and package review.
- Stop only the saved run that matches the stop request.
- Confirm that a publication job matches the complete saved event.
- Include permission details in the member inventory. [Catalogue](../catalogue/src/policy/README.md)
  checks the viewer before explaining one tool.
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

1. **An admin adds a tool server.** The server requests the catalogue and checks
   the reply before offering tools for review. A reply with a different request
   ID cannot supply the catalogue.
2. **The admin publishes the reviewed list.** Ops checks the saved
   `mcp.server_published` event. Under the database lock it asks
   [Models](../../models/main/src/admission/gateway-generation.ts) to record the settings for delivery.
3. **A member sends a chat message.** The [chat bridge](../../../apps/server/src/chat/bridge-conversation.ts)
   asks Tools to prepare personal accounts. A failed renewal removes that server
   from this turn's list before the bridge checks which other tools are allowed.

## How to run or test it

Run these commands from the repository root. The gateway test needs
[local NATS and a disposable PostgreSQL database](../catalogue/README.robot.md#gateway-preparation).

```sh
nice -n 10 npm run typecheck -w libs/tools/main
nice -n 10 npx vitest run apps/server/test/inventory.test.ts apps/server/test/bridge-turn-tools.test.ts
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
