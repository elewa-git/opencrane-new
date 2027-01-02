# Approver listener contract

## Catalogue reads

The [private launcher](../../infra/dev-stack/private-gateway.ts) injects
[catalogue approval](src/permissions/catalogue.ts) for both Gateway workers.
Only this operation imports the [read-only decision](../../libs/tools/catalogue-approval/README.robot.md#read-only-decision).
Check cancellation before and after the read. Never treat a catalogue reply
as permission to use a tool or release a credential. No key approval socket
or new listener handles this operation.

## Website permission tests

[startWebsiteApprover](src/permissions/website-listener.ts) accepts only the
pinned Gateway client for this website check. It needs the store and permission
binding for this installation. Supply one Pod IP and namespace, or use a
loopback certificate with neither setting. Close this listener before
closing the shared connections. The installed Approver never starts it.

[Website approval](src/permissions/websites.ts) accepts a request for the
installation's silo only. Read membership and ownership from the event store
and check the live admin relation and applied membership facts. Return both
positions on approval. A missing role or grant refuses access. Leave an outage
unavailable. Only the [test fixture](../../infra/dev-stack/test/website-permission.ts)
connects the operation to Gateway. The personal key listener accepts no website requests.

## Startup

The [shared launcher](../../infra/dev-stack/private-services.ts) calls
[startDecision](src/main.ts) after Agent Gateway opens its tool receiver.
Pass one [settings object](src/main.types.ts) after acquiring the silo lease.
The leader supplies the
budget actor, service identity, authorisation binding, provider verification settings and
network relays. Agent Gateway supplies the permit issuer and
`personalPreparation`. Call this operation once per tool request to obtain the
metadata reader and optional renewal function for the current installation.
Missing preparation blocks a personal tool. Keep the profile database, custody
and dispatch settings out of the [listener inputs](../../infra/dev-stack/private-gateway.ts).
Keep the same actor during shutdown.

The supplied port is `MODEL_DECISION_PORT`. Tests may pass zero. Bind only
to `127.0.0.1`. Wait for the listening event before returning the URL,
model list and close function. Binding errors reject startup.

## Personal key approval

Reject an unavailable identity check with the
[shared refusal](../../libs/tools/credentials/registration/README.robot.md#safe-refusal).
The refusal module does not load a profile or contact a tool.

The [launcher](../../infra/dev-stack/private-approval.ts) supplies
[personalKeyApproval](src/personal-key.ts) directly on owner and Compose stacks.
The packaged Gateway sends a reference to the standalone listener using its
[client role](../agent-gateway/README.robot.md#reference-only-approval-client).
The check receives the member, silo, MCP server,
connection and saved stream sequence. Validate this [reference](../../libs/tools/credentials/verification/src/check.ts)
before looking up any grant. Reject another silo, a stale or expired
catalogue, a lost grant and any tool outside the published read-only review.
Before the first access check, record the latest event position. Use the [saved review](../../libs/tools/credentials/bearer/src/bearer-connections.ts) to
bind the member and the complete published registration to a digest. Gateway calls
`confirm` after DNS. Within the final two-second authority check, reject any
change since that position on the member, ownership, grant and relevant team
streams. Check the original publication sequence and expiry as well. The
in-process permission gives Gateway the original expiry in milliseconds so a
late TLS handshake cannot carry the key. An
unrelated event cannot invalidate a check. A new grant or later publication
only allows a new request. Never accept a key or start a network call to the MCP here.

## Dedicated approval listener

[The listener](src/approval.ts) serves the [independent process](src/personal-main.ts)
and the isolated [exchange fixture](../../infra/dev-stack/test/approval-exchange.ts).
The shared launcher does not bind this port. The fixture uses a fresh loopback
port. Request the Gateway client certificate and verify the installation
authority and role before invoking any permission check. Close failed requests without
an error body. Keep the original permission check alive only until that same
TLS client returns the challenge and `confirm` rechecks its access.

Use the [private protocol](../../libs/tools/credentials/approval/README.robot.md#reference-approval-between-separate-services).
Any replica may accept a fresh exchange. A dropped connection loses the review.
It cannot move to a new process. This operation never authorises ordinary tool
dispatch and makes no changes to the event log. Close active connections and
pending TLS handshakes on shutdown.

## Standalone process

Run `node --experimental-strip-types apps/approver/src/personal-main.ts` from the
repository root. Only the two steps of personal reference approval are available.
Leave ordinary model, budget and dispatch traffic with the shared launcher.

Supply these [settings](src/personal/settings.ts). [Authz](../../libs/authz/settings/README.robot.md)
checks the installation’s silo, permission model and store. File paths must be absolute
and already normalised. Keep Gateway's client private key out of this process.

| Setting | Required value |
| --- | --- |
| `PERSONAL_APPROVAL_PORT` | Decimal TCP port from 1 to 65535. |
| `PERSONAL_APPROVAL_POD_IP`, `PERSONAL_APPROVAL_NAMESPACE` | Supply `status.podIP` and `metadata.namespace` together. Omit both for `127.0.0.1` on a local installation. Wildcards and host names are refused. |
| `PERSONAL_APPROVAL_CA_FILE`, `PERSONAL_APPROVAL_CERT_FILE`, `PERSONAL_APPROVAL_KEY_FILE` | The dedicated approval authority, Approver server certificate and matching key. The server certificate must cover `approver.<namespace>.svc` in the Pod or `127.0.0.1` locally. |
| `SILO_ID` | Silo that owns the saved references and permissions. |
| `OPENFGA_API_URL`, `OPENFGA_STORE_ID`, `OPENFGA_MODEL_ID` | HTTP or HTTPS origin without credentials and the existing store and authorisation model identifiers. |
| `NATS_URL`, `NATS_INBOX_PREFIX` | Event store address and `_INBOX.projection`. |
| `NATS_CA_FILE`, `NATS_CERT_FILE`, `NATS_KEY_FILE`, `NATS_NKEY_SEED_FILE` | Mount only `ca.crt`, `projection.crt`, `projection.key` and `projection.seed` for the read-only event store role. |

Use a TCP probe on `PERSONAL_APPROVAL_PORT`. There is no HTTP health endpoint.
The service reads the latest event position and checks an OpenFGA receipt before
listening. The receipt need not exist. An unavailable store, invalid credential or
bind failure stops startup with exit code 1. The TCP probe checks the listener.
Each approval still checks live access and fails closed if a dependency is lost.

Each TLS exchange has 15 seconds. The final confirmation must finish within
two seconds. On `SIGTERM` or `SIGINT`, stop accepting connections, discard
unfinished handshakes and approvals, then close the NATS connection. Check
replacement, refusal and shutdown with the [process tests](test/personal-main.test.ts).

## Request handling and shutdown

Import the handler from `@opencrane/models-decisions-handler`. The listener reads prices
from `@opencrane/models-pricing` and reports failures through
`@opencrane/observability`. The shared listener types are available from
`@opencrane/models-decisions-contracts`.

[Models](../../libs/models/decisions/README.robot.md#private-listener-routes)
describes current internal routes. Approver returns `404` for the four
[signed commands](../agent-gateway/README.robot.md#signed-service-commands),
`/maintenance/prepare`, `/dispatch/mcp/`,
`/settle` and `/computer-lost`. The [Budget listener](../budget/README.robot.md)
accepts the two settlement requests from the dispatcher.
The gateway receiver checks the permit against the approved body and route.
The current single-use dispatch checks require the same process
for authorisation and dispatch. A separate deployment must preserve that check
across replicas before receiving traffic.

Call `close()` to close active requests and wait for the server to stop.
Closing a stopped listener succeeds. Run the [socket test](test/decision-listener.test.ts)
for the pending request and repeated close cases. Use the
[launcher tests](../server/test/models/startup/models-main.test.ts) to check writer recovery.
