# Tools and accounts

[OpenCrane](../../README.md) › [Libraries](../README.md) › Tools and accounts

**Letting an assistant use another service**

Administrator adds a service → **Review and publish its tools** → Check access before each use

## What this is

An assistant may need to act in another service on a member's behalf. Tools lets an
administrator review what that service offers and choose which actions to make available. A
member may also need to connect a personal account before a particular action can be used.

## Where it fits

Chat uses these checks to decide which tools to offer in a turn, and the gateway uses the
published list to prepare its settings.

[Tools and accounts](../../docs/architecture/areas.md#tools-and-accounts)
connects the organisation's catalogue to the tools available in each chat.
The [gateway](../../apps/agent-gateway/src/discovery/install-worker.ts) asks
what a remote service offers. It uses [Discovery](discovery/README.md)
to request each page and check the complete list. Chat uses the
[turn readers](offers/README.robot.md#turn-access) directly to check
access before showing an account notice or offering a tool.

| Package | When to use it |
| --- | --- |
| [Tool offers](offers/README.md) | Check the requester, assistant, account and tool policy for a chat turn. |
| [Registry](registry/README.md) | Check public listings and suggest tool addresses for review. |
| [Discovery](discovery/README.md) | Request descriptions and lists, then check the complete catalogue. |
| [Add-on requests](addons/README.md) | Let members request a tool and administrators decide which reviewed tool to offer. |
| [Hosted tools](hosted/README.md) | [Check the image](hosted/admission/README.md) and [record tool definitions](hosted/capture/README.md) for one run. |
| [Hosted instances](instances/README.md), [commands](instances/main/README.md) and [results](instances/results/README.md) | Check a run, stop it or report its outcome. |
| [Tool review](review/README.md) | Record administrator choices and prepare the reviewed list for Agent Gateway. |
| [Catalogue approval](catalogue-approval/README.md) | Check the permission request and reply for one page of a registered catalogue. |
| [Catalogue](catalogue/README.md) | Check the tools a service offers. |
| [Catalogue authority](catalogue-authority/README.md) | Prepare catalogue history and read its state before relying on it. |
| [Gateway publication](gateway/publication/README.md) | Prepare gateway settings, check receipts and confirm requests match a published route. |
| [Tool credentials](credentials/README.md) | Check [startup requirements](credentials/startup/README.md) and verify [personal keys](credentials/personal/README.md) before storage. |
| [OAuth checks](credentials/oauth/README.md) | Check account settings, review revisions and saved renewals. |
| [Personal key approval](credentials/approval/README.md) | Check the member’s saved grant without receiving the key. |
| [Personal tool history](credentials/history/README.md) | Rebuild a saved profile before replacing a key or renewing sign-in. |
| [Connection registration](credentials/registration/README.md) | Match the reviewed server and identity tool. |
| [Personal account selection](credentials/selection/README.md) | Check whether the chosen profile still represents the same account. |
| [Credential release](credentials/release/README.md) | Match the saved decision, account and profile before releasing a credential. |
| [Personal profiles](credentials/profiles/README.md) | Match the selected account and confirm a saved change. |
| [Assistant consent](credentials/consent/README.md) | Check which assistants may use a selected personal account. |
| [Personal verification](credentials/verification/README.md) | Protect the key and check the account reply before storage. |
| [Personal key connections](credentials/bearer/README.md) | Stage a personal key, check access and record or revoke the connection reference. |
| [Account choice](credentials/choice/README.md) | Check membership, grants and account evidence to see whether a selected account is ready. |
| [Company credentials](credentials/company/README.md) | Read the company opt-in setting and check shared company account and provider evidence. |
| [Hosted images](images/README.md) | Connect the dispatcher to an image worker using the [scan contract](images/contracts/README.md). |
| [Image inputs](images/inputs/README.md) | Open operator settings and assemble scanner evidence for a saved attempt. |
| [Publisher verification](images/verification/README.md) | Check a publisher signature against the requested tool image. |
| [Image licences](images/licences/README.md) | Check the signed image against the operator’s package and notice review. |
| [Image malware](images/malware/README.md) | Send one regular file to the private scanner and verify the reply for Ops. |
| [Image vulnerabilities](images/vulnerabilities/README.md) | Check a verified package inventory against a local database. |
| [Dispatch](dispatch/README.md) | Check the destination and interpret evidence of delivery. |
| [Local tool calls](local/README.md) | Send the approved request to an installed tool with both version checks. |
| [Remote tool replies](remote/README.md) | Check revision support and keep credentials out of responses. |
| [Account setup](account-setup/README.md) | Give Server the operations for key submission, consent and renewal. |
| [Accounts](accounts/README.md) | Supply account setup, profile checks, OAuth services and maintenance. |
| [Account turn preparation](accounts/main/README.md) | Supply options and prepare tool servers that use personal sign-in for a chat turn. |
| [Company accounts](accounts/company/README.md) | Check an administrator, record the company opt-in choice and check shared company profiles. |
| [Tool policy](mcp/policy/README.md) | Check a signed tool request against saved administrator policy and personal choice. |
| [Personal permissions](personal-permissions/README.md) | Prepare the member’s tool settings within the administrator’s limits. This step does not approve a request. |
| [Approvals](approvals/README.md) | Check whether a call reached the tool and whether a waiting call matches. |
| [Approval decisions](approval-decisions/README.md) | Show approval cards, verify the member deciding a request, and record the decision and use of its permit. |
| [Approval record](approval-record/README.md) | Rebuild the visible approval record in order from saved events. |
| [Approval withdrawal](approval-withdrawal/README.md) | Check later changes against a pending approval so the caller can close stale consent. |

Server owns the member’s settings. [Agent Gateway](../../apps/agent-gateway/README.md)
verifies a candidate key with the registered service. For that check,
[Approver](../../apps/approver/README.md) receives only the saved references.
[Ops](../../apps/ops/src/worker.ts) removes credentials that are safe to delete.
A publication is an event in NATS JetStream. A PostgreSQL lock keeps the
worker preparing new settings and the worker delivering them in order.
[Models](../models/README.md) checks permission for each actual call.

```mermaid
flowchart LR
  server["apps/server<br/>setup and chat"] -.-> tools["libs/tools<br/>catalogue, accounts and approvals"]
  gateway["apps/agent-gateway<br/>identity check and tool delivery"] -.-> tools
  approver["apps/approver<br/>permission for the saved reference"] -.-> tools
  ops["apps/ops<br/>publication, image checks and cleanup"] -.-> tools
  tools -.-> isolation["libs/isolation<br/>stop the matching tool instance"]
  tools -.-> secrets["libs/secrets<br/>private credentials"]
  tools -.-> store["libs/event-store<br/>published tool lists"]
  tools -.-> models["libs/models<br/>connections and permissions"]
  tools -->|locks profiles and gateway updates| db["PostgreSQL<br/>shared lock"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the member have current permission?"} -->|Yes| yesPath["Continue to account and gateway checks"]
  decision -->|No| noPath["Tool stays unavailable"]
```

- A tool list is accepted only when the reply matches the request, and each definition is
  checked before review.
- Publishing a tool does not give anyone permission to use it, so the member's current
  permission and any account the tool needs are still checked.
- Only agents can request runtime tool use through Agent Gateway.
- Agent Gateway makes its own checks before a tool call goes ahead.
- A personal key is checked with the registered service before it is saved.
- If one account cannot be renewed, that service is left out while other approved services
  remain available.
- A disconnected account stops being used, even when a renewal is already in progress.

## What it is responsible for

- Register a remote service once per silo and show the result of discovery.
- Show a member the outcome of an approved call and whether a retry is possible.
- Register a hosted tool and check that the image decision belongs to the current scan.
- Ask Secrets to remove an old personal key only when the saved profile proves it is safe.
- Check who can receive a tool grant and record the change once.
- Explain why a member or assistant can or cannot use a particular tool.
- Show an administrator the saved grants and publication result for a registered service.
- Confirm a personal account after checking the identity returned by the service.
- Record whether an admin allows company accounts for the installed service.
- Check a member’s personal tool key before saving it.
- Record when sign-in settings change so a routine can check that the edit finished.
- List a member’s saved profiles and check which sign-in method is available.
- Confirm earlier account changes and show administrators the permitted profile details.
- Request tool descriptions without sending a member's credentials.
- Check the publisher, licences and reported vulnerabilities of a hosted image.
- Match a reply to the request and check each tool definition before review.
- Check published lists for changes and arrange delivery of gateway settings.
- Save requests for new services and the administrator’s decision.
- Check the owner of a tool instance and the worker reporting its status.
- Check a company account against its stored credential before a routine uses it.
- Renew each personal account independently when a chat needs tools.
- Stop using a disconnected account, including when a renewal is already in progress.

## Processes it handles

1. **An administrator adds a service.** The server requests its description
   and tool list. A reply for a different request cannot supply that list.
2. **An administrator publishes the list.** The worker checks the saved
   publication and prepares the corresponding gateway settings. The
   assistant can only use tools that pass the member's permission checks.
3. **One personal account needs attention.** The [chat bridge](../../apps/server/src/chat/turns/bridge-conversation.ts)
   leaves out that service when renewal fails. The assistant can still use
   other approved services in the same reply.

## How to run or test it

Run from the repository root. The [chat tests](../../apps/server/test/conversations/turns/tools/bridge-turn-tools.test.ts)
cover a failed renewal and a repeated request for the same tool list.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-discovery -w @opencrane/tools-accounts
nice -n 10 npx vitest run apps/server/test/conversations/turns/tools/bridge-turn-tools.test.ts
```

Ask a tool server about its capabilities. The caller supplies the stored
address, a network client and a signal to cancel the request.

```ts
import type { RemoteNetwork } from '@opencrane/isolation-network-https/types';
import { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { remoteRequest } from '@opencrane/tools-discovery/remote';

function discover(address: string, network: RemoteNetwork, signal: AbortSignal)
{
  return remoteRequest(address, InventoryMethod.Discover, undefined, network, signal);
}
```

## Where to read more

- [Why calls pass through a gateway](../../docs/adr/0002-gateway-agentgateway.md) explains routing.
- [Public imports](README.robot.md) link each operation to its contract.
- [Secrets](../secrets/README.md) explains where private account details live.
