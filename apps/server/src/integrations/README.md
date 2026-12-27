# Integrations

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Integrations

**Giving assistants safe access to tools**

Admin registers a tool → **Review and publish it** → Assistant requests a call

An assistant may need an outside service to finish a task, and an admin must first decide
what it can do there. This area handles tool registration, review and access, along with the
organisation's spending settings. Live calls to hosted tools are still unavailable.

## What it is responsible for

- Registers remote tool servers and hosted images, and records checked tool definitions.
- Requires an admin to review exact definitions, declared free use and approval details before enabling tools.
- Requests publication, meaning delivery of reviewed tool settings to the [AI gateway](../../../../GLOSSARY.md#agentgateway-ai-gateway), the program that forwards AI and tool calls, and reports its saved status.
- Gives or revokes tool access for people, groups and assistants, with explanations of saved rights.
- Reads, saves and removes company account opt-in for owners and admins without granting tool access.
- Lists the organisation’s tools using the
  [register contract](../../../../libs/protocol/tools/register/README.md).
  Reports each member’s own access and connection status. Reads saved personal profiles and saves account choices.
- Shows the status of [hosted tools](instances/README.md), records stop requests and checks worker reports.
- Serves model prices, spending limits and saved spending-change results.
  Spending totals include budget events saved since the read table was last updated.
- Keeps remote checks fresh and supplies the models process with the information needed to refuse changed tools.

**Finding and reviewing tools.** A [tool server](../../../../GLOSSARY.md#mcp-server-tool-server) makes outside actions available to the assistant. Agent Gateway reads saved registrations and checks its public HTTPS address through [Isolation](../../../../libs/isolation/README.md). It records exact definitions and when the check expires. It also records each tool's declared zero cost and approval details, including any need for recent sign-in. Missing declarations keep tools listed but blocked. Invalid declarations exclude them from the discovered list. Admins must review both definitions and free use even for read-only tools. Reviews refuse old definitions or settings from another connection. Descriptions are untrusted text, never instructions to the server. Successful discovery without credentials saves a stable connection reference; it creates no personal or company account.

The models process checks remote servers at startup and before their lists expire, including servers registered after startup. The built-in Memory policy uses the same expiry checks with the shipped recall definition. Its renewal makes no remote request. A restart begins with calls held. Failed checks, missing checks, changed definitions or a changed promise to check tool revisions pause calls. A list of registered servers that takes more than one second to read also pauses calls. Healthy servers with short-lived lists are checked before expiry. Changed servers stay paused until fresh checks, a new review and publication have matching gateway confirmation.

**Publishing and calling.** Publication requests alone enable nothing. Owners and admins can read Applying, Ready, Disabled or Unknown. Ready needs matching saved gateway and server confirmations. Checking an original change id reads status without sending settings, probing the gateway or repeating a write. Hosted registration recovery stays separate from publication recovery. Granting access to a draft server cannot publish its tools.

The models process replaces the gateway file under a PostgreSQL lock shared with the preparation worker, while it holds the spending-worker lock. It sends the latest saved configuration and checks the running gateway's reply. Startup settings supply no tool routes. After a restart, saved configuration alone cannot enable calls: each final check also needs the running gateway's confirmed configuration. Preparing publication alone never allows a paused call.

Each configured call is checked again immediately before sending. The tool server must compare the approved tool list and running instance before execution. Published remote calls use their saved destination through the shared checked HTTPS connection. The remote server must promise to refuse calls against a changed tool list. [Memory](../memory/README.md) discovery, recall and remember use these same checks. A reviewed tool's Allow mode also travels with a chat turn, so changing it to Ask prevents an old automatic call.

**Saved tool choices.** An admin can recover their own saved mode by its original
reference. Later changes keep the original receipt intact. Reading it checks current
access and reports current availability separately, without repeating the change.

**Saved facts.** Owners and admins can read registration, account requirements,
saved grants and publication separately. No account required does not mean a
connection was tested. For a personal key, [Agent Gateway](../../../agent-gateway/README.md)
runs a read-only identity check before Server saves the key. An organisation’s
company account choice does not verify a credential.
The reply does not claim permission for an assistant without a selected person and assistant.

**Access.** Owners and admins can read saved grant sources and browse suitable people, groups and assistants in small pages. A grant is a saved permission; its result reports database and permission progress separately. A lost reply can be checked by the original reference without repeating the change. Membership status is shown separately from saved grants. Departed people retain grant history but cannot use tools. Grant lists do not promise that a tool is ready.

Published calls require permission for both the person and the assistant. Removing either grant stops new calls and calls waiting to be sent, even while the permissions service is still applying the change. Giving the grant again allows calls once the saved content and permission updates are current.

Members can read explanations for their own accessible servers; owners and admins can read others. Explanations show why the person and assistant have access. Guessed private tools and servers get the same refusal. Missing grants return permission reasons only. Missing account support and unavailable checks have distinct reasons. These reads approve or start no calls.

Members can explicitly select or clear their own account choice. The receipt confirms only
the saved choice. Connecting never selects an account, and no company account replaces it.

**Saved personal profiles.** Members can read their own bearer and OAuth profiles, including revoked and disabled ones. Current owners and admins can inspect one member’s personal profile metadata and its admin block revision. The reply says whether it was saved, its revision and generation, and whether an admin block or unavailable server prevents use. The admin reply omits the account label and never enables calls.
The admin who disabled a profile can check the original change reference. The reply shows the saved disable and current block and profile status without repeating the change.

**Hosted images and instances.** An admin can register a hosted image and recover the result by its original request id. It stays Checking until a valid image-check result is saved. All four image checks must pass before admission. Registration does not fetch an image, discover tools or start a process; admission grants no tool access. A checked capture can save the tools from one exact running image for review. Every new run closes the old review before it can be captured. The live hosted transport and tool calls are still unavailable. Existing memory calls keep their own access checks.

Members can read their private instance and request its stop. Owners and admins can stop another member's instance and recover only their own stop confirmations. Reads never start an instance or release credentials; missing results stay unknown. Worker reports name one exact run. Only a fixed-length digest of the worker pass is kept, and it is removed at expiry. Expiry or replacement ends observation retries. Instance startup and wake remain unavailable.

**Spending settings.** The organisation models requests live here alongside tool settings. Owners and admins see saved budget-stop reasons and UTC resets. Every amount is an integer number of euro cents. Server sends signed changes to Agent Gateway. The budget writer checks selected groups and shared assistants before saving. Server checks the [receipt](../../../../libs/budgets/commands/README.md) against the signed change before confirming it. Personal assistants cannot receive a new cap. The installation's saved payer needs no group record. An unavailable choice asks the admin to correct it; lost admin rights still clear the page.

A zero limit or one lowered to the amount already spent stops affected work
as soon as the change is saved. Calls already sent can still report usage.
New paid calls pause once those charges reach a limit. No money is set aside.
[Chat](../chat/README.md) explains the saved spending stops it already delivers. Raising a limit permits new work but cannot reopen a stopped turn.

A lost spending-limit reply can be checked by its original request id. Current owners and admins see the saved amount and stop status. The original caller can still receive a minimal saved confirmation after losing that role while remaining a member. These checks save nothing and make no AI call. [Effects](../effects/README.md) loads call spending history before checking current admin access and handles supported resolutions of uncertain calls.

Members can request an add-on by name, purpose and optional web link from My tools.
Owners and admins see who asked and when in Integrations. They select a reviewed
tool to mark a request Added, or give a short reason to decline it. Members see
only their own requests and outcomes. Requests and decisions grant no access.

## Main files

| File | What it does |
| --- | --- |
| [Company accounts](company/README.md) | Check or save the organisation’s choice for the current registration. |
| [Add-on requests](requests/README.md) | Check membership, list requests and send checked changes to Tools. |
| [routes.ts](routes.ts), [facts.ts](facts.ts), [Saved facts](../../../../libs/tools/catalogue/access/src/facts.ts), [Registration](../../../../libs/tools/catalogue/main/src/registration.ts) | Serve registration, tool policy, publication, image checks and spending settings. |
| [Hosted registration review](../../../../libs/tools/credentials/startup/src/hosted-registration-review.ts) | Record a refusal when a hosted tool needs a lasting secret at startup. |
| [Remote discovery](../../../../libs/tools/discovery/src/remote.ts), [catalogue agent](../../../../libs/agents/catalogue/src/discover.ts), [Gateway installer](../../../agent-gateway/src/discovery/install-worker.ts) | Check remote addresses and collect exact tool definitions. |
| [Registry search](registry-search.ts) | Check one [search term](../../../../libs/protocol/tools/installation/src/registry-query.ts), ask the public registry for listings and let [Tools](../../../../libs/tools/registry/src/registry-search.ts) check its reply. |
| [Remote checks](../../../agent-gateway/src/discovery/remote-catalogue-watch.ts) | Keeps the models process's remote checks current. |
| [hosted-capture.ts](../../../../libs/tools/hosted/capture/src/hosted-capture.ts) | Checks an admitted workload and saves its actual tool definitions for review. |
| [Tool grants](../../../../libs/admin/permissions/src/integrations/README.md) | Admin checks membership and asks Tools to validate targets and save a change. |
| [Personal sign-in](personal/README.md) | Check the session and origin, then ask [Tools](../../../../libs/tools/accounts/oauth/consent/src/personal-oauth-actions.ts) to finish sign-in. |
| [Personal key route](personal/personal-key-routes.ts) | Ask [Tools](../../../../libs/tools/credentials/personal/README.md) to verify and save a member’s key. |
| [Profile list route](profiles/profile-list-route.ts), [account checks](../../../../libs/tools/accounts/README.md) | List the member’s own accounts and offer a supported sign-in method. |
| [Member tool settings](access/README.md) | Show which accounts an assistant still needs and let the member choose a profile and set permissions. |
| [Access checks](../../../../libs/tools/catalogue/access/README.md), [Explanations](access/explanation-routes.ts) | Check the session and request before [Tools](../../../../libs/tools/catalogue/explanation/src/tool-explanation.ts) checks the viewer and explains saved rights. No tool runs. |
| [profile-request.ts](profiles/profile-request.ts) | Rejects unexpected request bodies for both individual and list reads. |
| [Connection profiles](profiles/README.md) | Ask [Tools](../../../../libs/tools/accounts/README.md) for profile status or a saved change. Owners can disconnect a profile and administrators can block access. |
| [Failure checks](integration-failure.ts) and [reply states](integration-status.ts) | Reject invalid bodies and map errors to public outcomes without revealing private details. |
| [Request limits](instances/instance-input.ts), [instance-routes.ts](instances/instance-routes.ts), [instance-worker.ts](instances/instance-worker.ts), [Route options and worker passes](instances/instance.types.ts), [Startup requirements](../../../../libs/tools/credentials/startup/src/startup-credentials.ts) | Check instance requests, worker reports and hosted startup requirements. |

## How it connects

Admins and members use these settings from the website, and the models process uses the
saved results to allow or refuse calls.

The [server](../../README.md) registers these requests. [Models](../models/README.md) registers the tool-grant routes; [members](../members/README.md) supplies access reviews. The separate [models process](../models-main.ts) runs remote checks, gateway delivery and final decisions using the [models library](../../../../libs/models/README.md). [Background workers](../../../ops/README.md) apply saved changes to read tables and permissions.

```mermaid
flowchart LR
  server[Server] --> integrations["integrations<br/>tool settings and account choices"]
  integrations -->|Save settings and requests| tools["Tools"]
  tools -->|Append changes| events["Silo event log"]
  events -->|Read registrations| gateway["Agent Gateway"]
  gateway -->|Discover tools| remote["Remote tool server"]
  integrations -->|Read saved access and spending| models[Models]
  integrations -->|Check membership| members[People]
```

Browse [all server entry points and request handlers](../README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Is the tool reviewed, published and permitted?"} -->|Yes| yesPath["Continue checking the call"]
  decision -->|No| noPath["Keep the call blocked"]
```

- Admins review exact tool definitions and declared free use, even for read-only tools.
- A failed check or changed definition pauses calls until fresh checks, a new review and
  publication are confirmed.
- Both the person and the assistant need permission, and removing either grant stops new and
  waiting calls.
- Connecting an account never selects it, and a company account never replaces a member's
  choice.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/administration
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/browser
```
