# Tool catalogue

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Tool catalogue

**Giving assistants access to tools**

Register a tool service → **Review and publish its tools** → Offer them in a member's chat

## What this is

Before an assistant can use a service such as a company calendar, an administrator needs to
see what that service offers. The catalogue packages register the service, save access choices
and explain why a tool is available or blocked. This directory groups those packages and holds
their shared technical guides.

## Where it fits

Server, Ops and the models process import code from the catalogue and its related packages.
They use the results to show reviews, publish settings and decide which tools a chat may offer.

```mermaid
flowchart LR
  gateway["Agent Gateway<br/>startup review and discovery"] -.-> catalogue
  server["apps/server<br/>registration and access"] -.-> catalogue["libs/tools/catalogue<br/>registration, access and monitoring"]
  server -.-> hosted["libs/tools/hosted/registration<br/>hosted requests and image checks"]
  ops["apps/ops<br/>publication and image checks"] -.-> settings["libs/tools/gateway<br/>settings and delivery"]
  ops -.-> hosted
  worker["Image worker"] -->|claims the scan| admission["libs/tools/hosted/admission<br/>scan claims"]
  worker -->|submits the original proof| ops
  ops -->|saves a checked result| store
  catalogue -.-> review["Tool review<br/>choices and checked writes"]
  catalogue -.-> store["libs/events and libs/event-store<br/>saved changes and write receipts"]
  settings -->|installs settings and checks the response| gateway
  settings -->|holds the delivery lock| db["PostgreSQL<br/>shared locks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the tool match the current published list?"} -->|Yes| yesPath["Check choices and permissions"]
  decision -->|No| noPath["Hold the call"]
```

- A tool appears in a chat only when it matches the published list, the member's choices and
  the assistant's permissions, including consent for any personal account.
- When an administrator requires approval, a member cannot switch the tool to Allow but can
  still block it.
- If a service changes its tools or a check expires, calls wait until the definitions have
  been verified again.
- A hosted image with a bad signature is refused, while an unavailable scanner leaves it
  undecided.
- Passing the image checks does not start the tool.
- The saved publication is checked again before delivery, and a stop request must still
  apply before the tool is reported absent.

<details>
<summary>Technical details</summary>

Within [Tools and accounts](../README.md), the catalogue packages use
[Discovery](../discovery/README.md) to check a catalogue before publication. [Agent Gateway](../../../apps/agent-gateway/src/discovery/install-worker.ts)
asks for descriptions using the HTTPS client from [Isolation](../../isolation/network/https/src/remote-https.ts).
[Ops](../../../apps/ops/src/worker.ts) checks publications against the event log in
NATS JetStream. The [models process](../../../apps/server/src/models-main.ts)
checks the catalogue and arranges delivery. [Models](../../models/main/README.md)
checks the publication against the choices saved by [Tool review](../review/README.md).
A shared PostgreSQL lock
keeps [preparation](../gateway/configuration/README.md) and
[delivery](../gateway/delivery/README.md) in order. The [write receipt](../../event-store/receipts/README.md)
must confirm each observation before the gateway can report a tool as ready.
[Conversations](../../conversations/main/README.md) keeps the offer when Server sends
the same message again. Only the assistant can ask the gateway to use a tool.
When a member stops a tool, Ops supplies the [Isolation client](../../isolation/README.md)
that stops that particular run in Kubernetes.
For a hosted tool, [Server](../../../apps/server/src/integrations/routes.ts) also
sends the administrator’s [registration](../hosted/registration/src/hosted-registration.ts).
[Tool credential records](../../events/tools/credentials/README.md) describe any startup requirements.
The [image worker](../../../infra/clamav/image-worker.mjs) checks the saved
installation and claims a scan before preparing the image.
The [Ops writer](../../../apps/ops/src/dispatcher/images/image-admission-writer.ts)
requires original proof of that scan before saving the checked result.

</details>

## What it is responsible for

This directory has no manifest, `src/` or `test/` of its own. Each package supplies code for
a service to import.

| Package | What it owns |
| --- | --- |
| [Main](main/README.md) | Registration and monitoring |
| [Access](access/README.md) | Integration facts, grant changes and tool choices |
| [Explanation](explanation/README.md) | Member availability and the reasons behind it |
| [Memory](memory/README.md) | The initial Memory tool policy |

Together with discovery, the catalogue packages support these tasks.

- Register a remote address once for this silo and return its saved discovery result.
- Request descriptions without forwarding a member’s credentials.
- [Check remote tools](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) again before their saved lists expire.
- Check tool descriptions and show why a declaration was refused.
- Hold calls while a catalogue is unchecked or its evidence has expired.
- Explain a member’s saved grants and the current tool policy without running the tool.
- Show an administrator what was registered, which grants were saved and which list is live.
- Save a member’s [tool choice](access/src/tool-permissions.ts) within the admin’s rules.
- Check the [grant recipient](access/src/access-changes.ts) before recording a change.
- Preserve administrator choices during Memory setup.

Related packages cover gateway updates, hosted images and tool runs.

- [Gateway configuration](../gateway/configuration/README.md) verifies the saved publication
  before preparing a gateway update.
- [Gateway delivery](../gateway/delivery/README.md) loads the tool list and confirms which
  version the gateway accepted.
- [Hosted registration](../hosted/registration/README.md) registers a hosted image and matches
  the result to the same installation and scan. It verifies the image and checks its licence
  review and vulnerability report.
- [Hosted capture](../hosted/capture/README.md) needs those image checks for one run.
- The [startup credential check](../credentials/startup/README.md) shows the administrator why
  a hosted tool requires a different credential. The installer uses the same check.
- [Hosted instance commands](../instances/main/README.robot.md) check the member, administrator
  or worker before accepting a change to a tool run. They confirm that a stop request still
  applies before reporting the tool absent.

## Processes it handles

**A member starts a chat.** Server asks [Tool offers](../offers/README.md)
which tools match the published list,
the member’s choices and the assistant’s permissions. If a personal account
is required, the member must have allowed this assistant to use it.

**A member asks to allow a tool.** The [route](../../../apps/server/src/integrations/access/tool-permissions.ts)
passes the signed-in member’s choice. If the admin requires approval, the
member cannot switch to Allow. They can still block the tool for themselves.

**An administrator adds a service.** [Server](../../../apps/server/src/integrations/routes.ts)
checks the administrator’s access. [Registration](main/src/registration.ts) uses the
same reference if the administrator submits the same address again.
The [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
asks what the service offers. A reply with the wrong request identifier
cannot supply tools for the review.

**An administrator submits a hosted image.** The [handler](../hosted/registration/src/hosted-image-check.ts)
checks the saved request before [Ops](../../../apps/ops/src/dispatcher/hosted-image-inputs.ts)
loads the operator’s settings. A restart restores missing jobs.
The worker refuses an image with a bad signature. A second worker checks
for the [saved claim](../hosted/admission/src/hosted-admission.ts) before fetching image bytes.
An unavailable scanner leaves
the image without a decision. Passing these checks alone cannot start a tool.

**An administrator checks a service.** [Access](access/src/facts.ts) reads the
registration and checks the publication against the latest policy.
[Server](../../../apps/server/src/integrations/facts.ts) checks the administrator’s
current access before showing the result. If that person lost access while
waiting, they see none of the saved details.

**A member asks why a tool is unavailable.** The [Server route](../../../apps/server/src/integrations/access/explanation-routes.ts)
checks the session and the request. [Explanation](explanation/src/tool-explanation.ts)
checks who can see the answer before loading private rules. An admin can ask
about another member. An incomplete inventory cannot prove a grant is missing.

**A service changes its tools.** The [watch](main/src/mcp-catalogue-watch.ts) checks the current definitions before
allowing calls. If verification fails, the previous approval cannot authorise
changed tools.

**A member stops a tool.** The worker checks the saved request, asks Isolation
to stop the workload and reads the run again. A delayed reply cannot mark a
replacement run as absent.

**The administrator publishes a list.** Ops checks the complete event before
acquiring the same lock that delivery uses. If the publication was withdrawn,
the worker can stop without sending outdated settings.

## How to run or test it

Run from the repository root. These commands cover the catalogue with its gateway and hosted
registration packages. The worker tests need local NATS and a disposable
PostgreSQL database in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck \
  -w @opencrane/tools-catalogue \
  -w @opencrane/tools-catalogue-access \
  -w @opencrane/tools-catalogue-explanation \
  -w @opencrane/tools-catalogue-memory \
  -w @opencrane/tools-gateway-configuration \
  -w @opencrane/tools-gateway-delivery \
  -w @opencrane/tools-hosted-registration
nice -n 10 npx vitest run \
  libs/agents/catalogue/test/inventory.test.ts \
  libs/tools/gateway/delivery/test \
  libs/tools/hosted/registration/test \
  apps/ops/test/gateway/gateway-configuration.test.ts
```

Identify a remote server consistently within the same silo before registration.

```ts
import { remoteReference } from '@opencrane/tools-catalogue/registration';

export function locateServer(silo: string, address: string)
{
  const reference = remoteReference(silo, address);
  return reference.serverId;
}
```

## Where to read more

- [Main source guide](main/src/README.md) links the callers of registration and monitoring.
- [Discovery and publication rules](README.robot.md) give limits and recovery conditions.
- [Accounts](../accounts/README.md) handles the member’s own connection.
