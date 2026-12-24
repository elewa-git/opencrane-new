# Tools and accounts

## What this is

Discover remote tools, prepare gateway settings and renew personal tool access.
An admin can review what an external service offers before an assistant uses it.
A member may also need to connect their own account. If that account needs
attention, the assistant can still use tools from other servers.

## Where it fits

This package exports [Catalogue](../catalogue/README.md),
[Accounts](../accounts/README.md) and [Approvals](../approvals/README.md).
The [chat routes](../../../apps/server/src/chat/approvals.ts) use Tools
to check the outcome of an approved call. The [server](../../../apps/server/src/integrations/install-worker.ts)
requests descriptions from remote tool servers and uses the
[catalogue parser](../catalogue/src/inventory.ts) directly to check the replies.
[Hosted startup checks](../catalogue/src/startup-credentials.ts) also belong to Catalogue.
The [Ops worker](../../../apps/ops/src/worker.ts)
prepares gateway settings after an admin publishes a reviewed list. It also runs
[cleanup](../accounts/src/connection-cleanup.ts) when a member replaces or removes a key.
The [models process](../../../apps/server/src/models-main.ts) uses Tools to keep
that list current and deliver the latest gateway settings.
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
  tools -.-> approvals["libs/tools/approvals"]
  catalogue -.-> models["libs/models<br/>connections and gateway"]
  catalogue -->|locks gateway updates| db["PostgreSQL<br/>shared database"]
  accounts -->|locks profiles| db
```

## What it is responsible for

- Ask Secrets to remove an old personal key only when the saved profile proves it is safe.
- Record a remote service once per silo and show its discovery result.
- Request tool descriptions without forwarding a member’s credentials.
- Refresh the current silo’s remote tool lists while the models process holds leadership.
- Check the status of an approved tool call before offering to try again.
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
nice -n 10 npx vitest run apps/ops/test/gateway-configuration.test.ts
```

Given a saved server address, a network client and a cancellation signal,
request the first page of tool definitions.

```ts
import { remoteRequest } from '@opencrane/tools';

const page = await remoteRequest(locator, 'tools/list', undefined, network, signal);
```

## Where to read more

- [Tools and accounts](../README.md) describes the domain and its packages.
- [Application responsibilities](../../../ARCHITECTURE.md#application-responsibilities) explains where requests and jobs run.
- [Why the gateway routes calls](../../../docs/adr/0002-gateway-agentgateway.md) explains the gateway choice.
- [Operations and limits](README.robot.md) cover discovery, publication and renewal.
- [Catalogue code](../catalogue/src/README.md) and [account code](../accounts/src/README.md) show the callers.
