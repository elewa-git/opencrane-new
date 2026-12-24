# Tool catalogue

## What this is

Check a tool catalogue, prepare settings for a published version and stop a tool run.
An administrator needs to know what a service offers before deciding which
tools an assistant may use. The published list must match what the administrator
reviewed, even if several workers receive the same notification.

## Where it fits

Within [Tools and accounts](../README.md), this package uses
[Discovery](../discovery/README.md) to check a catalogue before publication. [Agent Gateway](../../../apps/agent-gateway/src/discovery/install-worker.ts)
asks for descriptions using the HTTPS client from [Isolation](../../isolation/main/src/network/remote-https.ts).
[Ops](../../../apps/ops/src/worker.ts) checks publications against the event log in
NATS JetStream. The [models process](../../../apps/server/src/models-main.ts)
checks the catalogue and arranges delivery. [Models](../../models/main/README.md)
checks that the publication is still current. A shared PostgreSQL lock
keeps preparation and delivery in order. The [write receipt](../../event-store/receipts/README.md)
must confirm each observation before the gateway can report a tool as ready.
[Conversations](../../conversations/main/README.md) keeps the offer when Server sends
the same message again. Only the assistant can ask the gateway to use a tool.
When a member stops a tool, Ops supplies the [Isolation client](../../isolation/README.md)
that stops that particular run in Kubernetes.
For a hosted tool, [Server](../../../apps/server/src/integrations/routes.ts) also
sends the administrator’s [registration](src/hosted/hosted-registration.ts).
[Tool credential records](../../events/tools/credentials/README.md) describe any startup requirements.
The [image worker](../../../infra/clamav/image-worker.mjs) checks the saved
installation and claims a scan before preparing the image.

```mermaid
flowchart LR
  gateway["Agent Gateway<br/>installation and refresh"] -.-> catalogue
  server["apps/server<br/>registration and access"] -.-> catalogue["libs/tools/catalogue<br/>discovery and publication"]
  ops["apps/ops<br/>publication and image checks"] -.-> catalogue
  worker["Image worker<br/>scan results"] -.-> catalogue
  catalogue -.-> store["libs/events and libs/event-store<br/>saved changes and write receipts"]
  catalogue -->|installs settings and checks the response| gateway
  catalogue -.-> isolation["libs/isolation<br/>remote sites and workloads"]
  catalogue -->|holds the delivery lock| db["PostgreSQL<br/>shared locks"]
```

## What it is responsible for

- Check addresses in the public registry without contacting any listed service.
- Register a remote address once for this silo and return its saved discovery result.
- Request descriptions without forwarding a member’s credentials.
- [Check remote tools](../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) again before their saved lists expire.
- Check tool descriptions and show why a declaration was refused.
- Match a hosted tool list to the exact workload under review.
- Confirm that a stop request still applies before reporting the tool absent.
- Verify the saved publication before preparing a gateway update.
- [Load the tool list](src/gateway/README.md) and confirm which version the gateway accepted.
- Hold calls while a catalogue is unchecked or its evidence has expired.
- Fit the reviewed definitions into the space left in the computer message.
- Check that both the member and the assistant can use the service in this chat.
- Explain a member’s saved grants and the current tool policy without running the tool.
- Show an administrator what was registered, which grants were saved and which list is live.
- Save a member’s [tool choice](src/policy/tool-permissions.ts) within the admin’s rules.
- Check the [grant recipient](src/policy/access-changes.ts) before recording a change.
- Check the member, administrator or worker before accepting a change to a tool run.
- [Refuse a hosted tool](src/hosted/hosted-registration-review.ts) that needs a lasting startup secret.
  Check a [startup declaration](src/startup-credentials.ts) without loading the discovery worker.
- Register a hosted image and record the result for the same installation and scan.
- Verify a hosted image and check its licence review and vulnerability report.
- [Record add-on requests](src/addon-requests.ts) and check the selected tool before saving a decision.
- Preserve administrator choices during Memory setup.

## Processes it handles

**A member starts a chat.** Server asks which tools match the published list,
the member’s choices and the assistant’s permissions. If a personal account
is required, the member must have allowed this assistant to use it.

**A member asks to allow a tool.** The [route](../../../apps/server/src/integrations/tool-permissions.ts)
passes the signed-in member’s choice. If the admin requires approval, the
member cannot switch to Allow. They can still block the tool for themselves.

**An administrator adds a service.** [Server](../../../apps/server/src/integrations/routes.ts)
checks the administrator’s access. [Registration](src/registration.ts) uses the
same reference if the administrator submits the same address again.
The [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
asks what the service offers. A reply with the wrong request identifier
cannot supply tools for the review.

**An administrator submits a hosted image.** The [handler](src/hosted/hosted-image-check.ts)
checks the saved request before [Ops](../../../apps/ops/src/dispatcher/hosted-image-inputs.ts)
loads the operator’s settings. A restart restores missing jobs.
The worker refuses an image with a bad signature. A second worker checks
for the [saved claim](src/hosted/hosted-admission.ts) before fetching image bytes.
An unavailable scanner leaves
the image without a decision. Passing these checks alone cannot start a tool.

**An administrator checks a service.** [Catalogue](src/facts.ts) reads the
registration and checks the publication against the latest policy.
[Server](../../../apps/server/src/integrations/facts.ts) checks the administrator’s
current access before showing the result. If that person lost access while
waiting, they see none of the saved details.

**A member asks why a tool is unavailable.** The [Server route](../../../apps/server/src/integrations/explanation-routes.ts)
checks the session and the request. [Catalogue](src/policy/tool-explanation.ts)
checks who can see the answer before loading private rules. An admin can ask
about another member. An incomplete inventory cannot prove a grant is missing.

**A service changes its tools.** The watch checks the current definitions before
allowing calls. If verification fails, the previous approval cannot authorise
changed tools.

**A member stops a tool.** The worker checks the saved request, asks Isolation
to stop the workload and reads the run again. A delayed reply cannot mark a
replacement run as absent.

**The administrator publishes a list.** Ops checks the complete event before
acquiring the same lock that delivery uses. If the publication was withdrawn,
the worker can stop without sending outdated settings.

## How to run or test it

Run from the repository root. The worker tests need local NATS and a disposable
PostgreSQL database in `PG_TEST_URL`.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-catalogue
nice -n 10 npx vitest run apps/server/test/inventory.test.ts apps/ops/test/gateway/gateway-configuration.test.ts
```

Identify a remote server consistently within the same silo before registration.

```ts
import { remoteReference } from '@opencrane/tools-catalogue';

export function locateServer(silo: string, address: string)
{
  const reference = remoteReference(silo, address);
  return reference.serverId;
}
```

## Where to read more

- [Source guide](src/README.md) links the callers and the delivery code.
- [Discovery and publication rules](README.robot.md) give limits and recovery conditions.
- [Accounts](../accounts/README.md) handles the member’s own connection.
