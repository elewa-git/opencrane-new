# Local Helm package: operator notes

This chart was written here because the OpenCrane 1 source folder named in
`plan.md` is not present on this box. Its chart version is `0.1.0`. It has no
external chart dependencies. The chart's services are ClusterIP only. It creates
no Ingress or Gateway. `preflight.mjs` compares every image with
`reviewed-images.json` and requires the exact digest; the chart repeats the
digest and exposure checks at render time. The server and website share one
source image, pinned by the OCI index digest in the local registry. A missing
entry always refuses installation. `npm run check:package-licences` checks the
reviewed contents of every pinned image. It refuses unknown application licences,
non-OSI application licences and operating-system packages without a matching
Debian main or PostgreSQL apt archive review.

The [Admin API deployment](chart/templates/admin-api.yaml) runs the Server image
with `apps/admin-api/src/main.ts`. Use an image built from these sources.
`adminApi.replicas` defaults to one. Each replica uses its Pod address and port
8080. The private Service accepts connections from Web Pods in this namespace.
It has no public route. Each Pod requests 50 millicores and 128 MiB and has limits
of 500 millicores and 512 MiB. These are scheduling settings, not measured usage.
The init container waits for the organisation binding. The listener receives
only its session settings, silo binding, database and command credentials.
It cannot mount the Kubernetes service account token or the login client secret.

Set `organisation.name` in the Helm values to the installation's public name.
It defaults to an empty string. The chart passes it only to the web container as
`ORGANISATION_NAME`. `web.mjs` uses `web-page.mjs` to HTML-escape it into the
`opencrane-org` meta tag when serving `index.html`, directly or for browser routes.
Sign-in, the organisation shell and workspace show the trimmed name. Empty names
keep each screen's fallback. This setting grants no access and adds no API route.
`web-page.test.mjs` checks escaping and absence; `chart-render.test.mjs` checks
that the value reaches the web container.

The root `.dockerignore` excludes repository test folders and test files from the
package build. Its allow-list includes provider startup, model settings and the fleet
guard. `runtime-context.test.mjs` checks these paths in the Docker build context
before the application image is built. It also checks the file-sharing stand-in and
its shared exec-call builder and terminal masking example, then runs the recursive
runtime import checker on the copied context. Removing any of these helpers must
make that checker refuse it.
The context includes `web.mjs` and its
shared `web-page.mjs` renderer.
The development static server imports the upgrade handler from `web.mjs`;
importing it does not start a package listener. For ordinary HTTP, the package
proxy removes connection-specific headers in both directions, including any
fields named in `Connection`. The browser connection keeps its own idle timeout
and body framing. The proxy uses a fresh server connection for each ordinary
HTTP request. It logs a failed request with the system error code and sends the
request only once. `web-proxy.test.mjs` checks that a budget read opens a new
connection after the website closes its idle connection. It also checks that a
survey save reaches the server after the server closes its idle connection,
and that a failed save logs a safe warning without a second send. The upgrade handler
uses Node's HTTP upgrade response, preserves both initial byte buffers and closes
both connections on either peer's error or closure. It logs connection errors
through the structured logger before closing. A failed viewer write cannot stop
the website process or leave its upstream connection open. `web-proxy.test.mjs`
runs the actual package entrypoint against a local backend and injects the observed
EPIPE at the client transport boundary; it requires both peers to close and a later
HTTP request to succeed.
The runtime cleanup also removes the nested `fast-uri/test` and
`json-schema-traverse/spec` folders installed with the Tools discovery validator.
`image-layers.test.py` checks the removal list against nested dependencies in
`package-lock.json` and looks for these paths in every layer of the finished image.
It keeps the image scanner files used by the server's image evidence import,
plus the packaged scanner's HTTPS and approved-database checks.
`scripts/private-memory-qualification/memory-image.test.ts` builds this Dockerfile,
checks the packaged source folders for tests, and runs both memory checks against
disposable NATS. It does not qualify live memory delivery or enable admission.

The `runner-protection` stage builds the [C Node-API helper](../../libs/isolation/protection/src/runner-protection.c)
for both the server and the collector. The collector links to the same file as the
server, at `/app/libs/isolation/protection/src/runner-protection.node`. The build uses Debian
main GCC (GPL-3.0 with the GCC runtime exception) and libc development headers
(LGPL-2.1-or-later). Only the helper enters the runtime stage; it uses the existing
Node API (MIT) and glibc (LGPL-2.1-or-later). Its source uses this repository's
AGPL-3.0-or-later licence. All are OSI-approved. No npm dependency is added and no
reviewed image digest is changed. `runner-image.test.ts` builds this same stage
and measures real restricted containers; these fixtures do not qualify deployment.
Knip ignores only the helper's generated `.node` import, which exists in the image
after compilation. The source and its TypeScript callers remain checked.

The server image includes the canary process reader at
`/app/scripts/private-memory-qualification/live-inventory-probe.ts`. The reader
requires the supervisor's protected launch record and a current local protection
reply before it reports a helper. An absent helper refuses collection.

`chart/.helmignore` excludes `templates/README.md` so Helm does not try to render
the guide as a Kubernetes resource. `chart-render.test.mjs` renders the real chart
with made-up digest-pinned images and credential reference names. It checks that
each rendered document is a Kubernetes resource and comes from a YAML template.
CI runs it beside the other package tests. A missing Helm binary fails the check;
the test never skips rendering. Run it locally with:

```sh
nice -n 10 node --test infra/package/chart-render.test.mjs
```

Claim a secondary slot with `infra/dev-stack/claim.sh`. Set `DEV_STACK_ID` to the
returned id. `infra/dev-stack/run.sh package-prepare --id "$DEV_STACK_ID"` creates
only `opencrane-package-$DEV_STACK_ID`. It records the namespace UID, cluster, release,
worktree and heartbeat in the private slot directory. The slot lock prevents preparation
while Compose runs. Run `prepare.ts` with the private values file to create runtime
Secrets, separate backup encryption and public-mode sign-in Secrets. Preparation uses
the development sign-in app in the OpenCrane 2 Dev organisation. Before Helm install
or upgrade the [installer](key-check-secrets.ts) verifies or creates immutable Secrets
`gateway-key-check-server` and `gateway-key-check-agent-gateway`. A retry uses the same
pair after interruption. It removes the private staging files after verifying both writes.
The independent approval roles use `personal-key-approval-agent-gateway` and
`personal-key-approval-approver`. The listener admits exactly
`approver.<owned namespace>.svc` as its certificate name. Each immutable Secret has
`ca.crt`, `tls.crt` and `tls.key`. The two exchanges cannot share an issuer, key or certificate.
Only public fingerprints remain in the private slot after provisioning. The approval pair
also requires a local fingerprint when resuming an unpinned installation. The staging
directory and receipt include a hash of the namespace UID. A reused slot cannot inherit
a previous installation's pending credentials.
Read-only restore skips these identities. Secret values stay in private files and Secrets.
Owner bootstrap seeds ownership and checks its permission receipts before opening
the server, so the first owner command does not race an unapplied ownership change.
The default owner bootstrap links the separate development sign-in account to the
privately configured owner member in this install. Public-address mode skips that
bootstrap and uses the first-owner token claim described below. Neither path edits
the existing Zitadel user with that email.

The `runtime` secret supplies text settings to the server and workers.
The dispatcher maps `DATABASE_URL` to `HANDLER_DATABASE_URL` for its queue, manifest,
checkpoint and receipts. It maps `CONTENT_DATABASE_URL` to the secret's `DATABASE_URL`,
the existing server read-role URL, for the gateway configuration lock. It never uses
`PROJECTION_DATABASE_URL` for this connection. Offline Helm rendering checks both
references; this does not qualify live gateway delivery in a packaged install. The
`runtimeFiles` secret holds certificates, model files and the local stub key.
An init container copies those files into memory, gives them to the `node` user
and sets mode 0400. The server, model process, workers and bootstrap Job mount
the copy read-only. Conversations need no key volume or wrapping Secret.
The default `models.mode: stub` keeps the local stand-in. Set `models.mode: provider`
before preparation to use a connected provider. The `postgres` secret holds PostgreSQL startup
settings. The `nats` secret holds `nats.conf` and its private certificate files.
The `openfga` secret holds its database settings. The `bootstrap` secret holds
database setup credentials. The installer checks the required Secrets and
fields before Helm applies resources. NATS, PostgreSQL and OpenFGA URLs must use the private service
names in the chart.

The chart requests 100 mCPU for the dispatcher and allows it to use one CPU.
It runs the reaction workers and checks computers in the same process, so both
need time when many events arrive together. Other workers request 20 mCPU and
have a 300 mCPU limit. The packaged worker starts `apps/ops/src/worker.ts` through
`worker.mjs`, so it uses the same dispatcher query and transaction pools as the
development stack. Ordinary pools allow two connections each. The dispatcher allows
one worker per handler and keeps four separate queue-query connections. The full
service budget, including OpenFGA and backup checks, is 95 against PostgreSQL’s
100 connections (three reserved for superusers). The server shares its ordinary pool
for short personal OAuth locks. Provider requests hold no database connection. Models
keeps a separate two-connection pool for personal work. Two ordinary connections remain
available when every pool is full. Workers and OpenFGA use `Recreate`
updates to avoid opening two sets of pools during replacement. The
[worker contract](../../apps/ops/README.robot.md#live-workers) owns these settings.

Pass a JSON values file, which Helm accepts as YAML, with the reviewed images,
eight secret names and all three legacy exposure flags set to `false`. The optional
`exposure.public` settings are described below.

Preflight and Helm run from the values file's directory and receive only its
filename. The private directory remains in the child process's working directory,
outside its command arguments. The chart, preflight script and image review use
absolute paths under this worktree so they remain available from that directory.

```sh
infra/dev-stack/run.sh package-prepare --id "$DEV_STACK_ID"
DEV_STACK_ID="$DEV_STACK_ID" node --experimental-strip-types infra/package/prepare.ts /private/values.json
infra/dev-stack/run.sh package-up --id "$DEV_STACK_ID" --values /private/values.json
DEV_STACK_ID="$DEV_STACK_ID" infra/package/forward.sh
infra/dev-stack/run.sh package-down --id "$DEV_STACK_ID"
infra/dev-stack/down.sh --id "$DEV_STACK_ID"
```

On install and in-place update, Helm runs one short Job on each node that accepts
computer Pods. It skips nodes closed for scheduling and nodes with a
`NoSchedule` or `NoExecute` taint, a Kubernetes setting that keeps ordinary
Pods off the node. The Jobs use the approved digest, pull policy and gVisor runtime
used by computers. They reuse an image already on the node. Each Job has two
minutes to finish. The installer allows for Helm to run the Jobs one at a time,
then checks that every node that can run computers had a Job. A node that becomes
available during warm-up stops readiness. Helm reports the checked Job name and
reason on failure. Kubernetes can remove finished Jobs after two minutes.

Before an ordinary install or update reports ready, `warmUpPackage` runs four
checks. It waits for all installed projections, including Memory, and the dispatcher
to reach the event sequence recorded at the start of the check. The checkpoint
reader is shared with scheduled backup. Catch-up allows two minutes and uses no
whole-stream read. It then runs the existing nightly backup once and checks its
published set through the backup catalogue. This runs after the update releases
its maintenance lock. The server's `/auth/login` request runs once, after backup
has restarted that server, so sign-in discovery stays cached in the serving process.
Finally, the node check confirms that every eligible node was included in the
successful computer image pull. Failure stops the command and names the failed
step. An update whose warm-up fails remains installed for operator inspection;
its earlier health checks still restore the previous images on failure.

Recovery installs remain empty and do not run this warm-up. The blocked CNPG and
three-peer previews cannot bypass the ordinary backup requirement. No new setting
or progress interface controls warm-up.

The forwarder binds only `127.0.0.1`, on port 25106 or 25206. No Tailscale
Funnel or public listener is created. A package namespace keeps its slot busy
after the launcher exits, including past the 15 minute claim grace period.
The chart caps each main container at 500m CPU or less and 512Mi memory or less;
the PostgreSQL and NATS volumes request 1Gi each.
Kubernetes errors also keep the slot busy. Cleanup checks the recorded worktree,
namespace UID, annotations and first Helm release secret UID before uninstalling.
It deletes only the package namespace in that slot. A failed Helm install can be
cleaned through `package-down` before releasing the slot. The installer saves an
ID from `randomUUID()` before calling Helm with
`--labels opencrane.dev/install-id=<id>`. Helm stores that label on its release
Secret. Cleanup requires the saved ID to match the label, including when the
Secret UID was already saved. If the launcher stops before saving the UID, cleanup
recovers it only from the matching Secret. A later foreign or unlabelled release
is refused. Older records without an install ID cannot authorise release removal.
If Kubernetes is unavailable during secondary
`down`, Compose stops while the package record stays in place for a retry.
Cleanup lets computer claims release their Pods and volumes before Helm removes
the computer warm pool.

`fresh-twice.ts` and `capture.mjs` refuse the owner id and any
`OPENCRANE_FLEET_TASK` marker before configuration is evaluated. The capture script
also reads the saved settings and refuses real mode before signing in or sending chat.
Importing the runner's assertion helpers does not start a qualification run.
The isolated refusal tests live in `infra/dev-stack/journey-refusal.test.ts`.

`fresh-twice.ts` repeats the preparation, Helm install, loopback forward,
browser capture and package cleanup on one claimed secondary slot. Pass the
slot id through `DEV_STACK_ID`, a private values file as its only argument,
and `ZITADEL_KEY_FILE` as a path. The runner reads the test owner's verified
email from Zitadel without changing the provider. It requires the slot's
existing test account and runs provider setup in read-only mode during private
preparation. This mode creates only the slot's local settings and credential
copies; it refuses a missing provider app or user.
It checks the saved claim
before each install, compares both Helm install ids, PVC UIDs and OpenFGA store
ids, and refuses older Kubernetes or silo events, old member or chat data, and
wrong owner bindings. The empty-data check covers conversations, files and all five
memory tables: facts, changes, dependencies, maintenance runs and maintenance
bindings. The runner fixture tests use fake Helm and kubectl commands. Each
refusal records no writes after the simulated namespace preparation; a valid
claim reaches both commands. The live runner checks the actual `/auth/me`
subject at 1280 and 390
through `capture.mjs`. The four PNG files for each run are saved with
`fresh-1-` or `fresh-2-` in `docs/process/p5-1-live/`. Browser failures keep the step and a short timeout or network error. Other
error text is withheld so cookies, tokens, Secret contents and page bodies cannot
enter the runner log. No extra browser retries are added.
`qualification-signin.mjs` runs the packaged sign-in and token journey using private
JSON input on stdin. It requires a claimed secondary slot and stand-in provider
settings. Its receipt directory comes from `JOURNEY_RECEIPT_DIR`. The coordinator
prepares joined membership access before the first protected workspace read.
The packaged browser drivers enter credentials when the sign-in fields are ready,
even if the sign-in service has unrelated background requests open.
`qualification-failure.mjs` keeps only a fixed step name and an allowlisted error
code. Failed chat checks also record the operation and numeric HTTP status,
without request addresses or response text. Each role and width captures its failure
before closing its browser context.
Its tracked `tls-cleanup.mjs` and `join-handoff.mjs` helpers close tunnels and
prepare joined access. The executable-import test reaches the slot refusal before
configuration, so missing local imports fail without starting a stack.
The original owner's reuse must return `token_used`. The member probe requires
HTTP 409 with `owner_exists` and verifies that both identities keep their roles.
Screenshots mask form inputs, including sign-in and token fields. Screenshot failure
is recorded separately and never replaces the original journey failure.

A failed run still calls
owned `package-down`; inspect the claim before trying again. The operator
records the bridge probe, other-resource comparison and mobile screen review
in `docs/process/p5-1-local.md`.

The chart runs the member, catalogue, computer, conversation, file, budget,
audit and routine read-table workers, plus the dispatcher. It starts the model gateway beside the server
and installs the checked computer template and a zero-size warm pool. One computer
is claimed per assistant, including shared group assistants, and starts when needed.

Only Server gets `GATEWAY_COMMAND_URL` (`http://127.0.0.1:43008`) and
`GATEWAY_KEY_CHECK_URL` (`https://127.0.0.1:43009`). Only models gets
`GATEWAY_COMMAND_PORT` and `GATEWAY_KEY_CHECK_PORT`. Approver still checks permission
and signing keys on `MODEL_DECISION_PORT` (43001). All three ports stay on Pod loopback.
Each TLS role mounts only its CA, certificate and key read-only at `/run/gateway-key-check`.
Restarts reuse the same pair. The issuer destroys the signing key for its ten-year CA.
[Plan renewal](PILOT.md#renew-the-private-key-check-certificates) in the last 30 days.
Fresh installs refuse private command settings and `MODEL_DECISION_URL` in shared
values and Secrets. Both installs and upgrades refuse shared `GATEWAY_KEY_CHECK_*` and
`PERSONAL_APPROVAL_*` settings. Neither approval role may be named as another Secret.
Reject shared settings and mounted filenames containing a separate `custody`
or `keyring` name. This includes `CONNECTION_CUSTODY_FILE`, the private proxy
settings and `connection-custody.json`. The chart checks Helm values on install,
upgrade, paused update and read-only restore. The installer also checks both
shared runtime Secrets. Refusals omit the supplied values.
The [Approver Deployment](chart/templates/approver.yaml) serves personal key checks
on `approver.<namespace>.svc:43010`. Set `approver.replicas` to a positive integer
independently of `adminApi.replicas`. A paused update sets the replica count to zero.
Read-only restore omits this Deployment, Service, ingress policy and both role mounts.
Only the `models` container mounts the Gateway client role. Only `approver` mounts
the listener role. Both use `/run/personal-approval`. The ingress policy sees the
Server Pod, so the listener also requires the Gateway certificate on every request.
Server does not receive that certificate.

Approver waits for the bootstrap receipt before opening the listener. It uses the
projection NATS account and the bound OpenFGA model. It receives no database URL,
provider key, member secrets or writer identity. Its TCP readiness check starts
passing after it has read both services. Each request checks the current grants.
The ordinary dispatch permit still belongs to the private models process.

Helm records `keyCheckFingerprint` for submission and `personalApprovalFingerprint`
for approval. An explicit upgrade adds `keyCheckRevision` or `personalApprovalRevision`
only when that pair needs renewal. Each suffix is the first 24 hex digits of
the prior pair's public fingerprint. Check the old and proposed versions before
changing the release. Rollback requires every identity pinned by its target.
A release that predates approval has no approval pair to verify.

The private models container runs Budget on loopback port 43005
(`BUDGET_SETTLEMENT_PORT`). Its TCP relay forwards that port through the
`server` ClusterIP. Only the dispatcher gets `BUDGET_SETTLEMENT_URL`
(`http://server:43005`) for `/settle` and `/computer-lost`. The Server ingress
policy admits only dispatcher Pods in the same namespace on this port.
Both settings are forbidden in shared runtime values and Secrets.

The models container also runs Agent Gateway's private Memory preparation
listener on `GATEWAY_MAINTENANCE_PORT` (43007). Only the dispatcher receives
`GATEWAY_MAINTENANCE_URL` (`http://server:43007`). The same namespace and
dispatcher restrictions apply to both private ports. Shared runtime
settings and Secrets cannot override either destination.

Only the models container gets `TOOL_DISPATCH_PORT`. Each installation binds
port 43006 on its own Pod's loopback interface. The relay and Server Service
do not forward it. Shared runtime values and Secrets cannot set it.

The packaged computer keeps the development template's complete volume list and mounts.
Its web exchange uses an 8 MiB memory volume at `/run/computer-web`. Private, Codex,
control and desktop memory volumes remain 16 MiB each. The root filesystem stays read-only.
On a fresh install, Helm waits for a Job on each uncordoned node without a
`NoSchedule` or `NoExecute` taint. The Jobs use the same gVisor runtime
class and the same `images.computer` digest as the computer template. The digest gives
both Kubernetes' `IfNotPresent` pull policy. The offline render includes the Job image,
so the existing image and licence checks cover it. The Jobs run `/bin/true` without
mounts or an API token. Each Job fails after two minutes if it cannot finish.
Helm removes successful Jobs and keeps failed Jobs for inspection. A failed Job
stops Helm before it applies the release. `package-up` names the failed pull and
directs the operator to the Job and its Pod events.
The installer reads the server Service ClusterIP and puts that IP in the computer ConfigMap. The computer policy permits only TCP
port 43000 to the server Pod and has no DNS egress. The Memory worker runs beside
the members worker so both stop when the members Deployment stops. Object
storage and the scanner run inside this chart. The file worker still projects events; object
storage is content, and the upload command remains the only business write.

## Offline website permission credentials

[websitePermissionSecrets](key-check-secrets-websites.ts) takes the namespace
and UID verified by the [installer](../dev-stack/packaged.ts). The
[ownership tests](chart.test.mjs) replace the Kubernetes client. They check
that the installer stops if its slot directory or namespace changes or
the Gateway roles are swapped. No installation command, chart, upgrade or
rollback reads these roles or grants their holders new access.

Each immutable Secret holds only `ca.crt`, `tls.crt`, `tls.key` and `peer.crt`.
Only the named role receives its private key. The opposite role receives
its public certificate. Each row requires its own issuer and private keys.

| Sender Secret | Listener Secret | Listener DNS |
| --- | --- | --- |
| `website-request-admin-api` | `website-request-agent-gateway` | `agent-gateway.<namespace>.svc` |
| `website-approval-agent-gateway` | `website-approval-approver` | `approver.<namespace>.svc` |

One public `websitePermissionFingerprint` binds both pairs to this namespace
and UID. Staging keeps a private directory until the installer reads back all
four roles and verifies every file. Only the public receipt remains on the host.
If a write stops, resume with the same receipt and the matching staged files.
The installer never replaces an existing role. Refuse a missing role after
cleanup, an unrecognised receipt, or certificates with less than an hour left.
The [installer tests](key-check-secrets.test.ts) also check each role through
the [app's file reader](../../libs/computers/website-permissions/src/settings.ts).

## Survey and Memory keys

Normal installs publish the bundled Recall, Remember, Correct and Forget policy
through existing MCP events. The system review accepts only the exact shipped
definitions and review details.
No member or assistant gets a grant from installation. Onboarding completion
saves personal read and write grants through `seed-model-grants`. The models process
renews the built-in catalogue’s five-minute checks without remote discovery.
It reaches the Memory server at `MEMORY_MCP_UPSTREAM=127.0.0.1:8080` in the same Pod.
Both containers receive the Pod uid as `MEMORY_MCP_GENERATION`. A replacement Pod
gets a new generation; a restarted server also refuses passes issued before it started.

Normal installs create two 1 GiB claims, `personal-secrets` and `memory-secrets`.
The server uses `PERSONAL_KEY_DIRECTORY=/var/lib/opencrane/personal-secrets/keys`
and `MEMORY_KEY_DIRECTORY=/var/lib/opencrane/memory-secrets/keys`. The server
reads and writes personal keys. The Memory projection mounts its keys read-only. The
dispatcher can remove retired Memory keys. The setup containers check the
directories before these processes start. They set mode 0700 and uid 1000.
Processes create files with mode 0600. The setup containers check that existing
key files are regular files owned by uid 1000 with mode 0600. Memory can briefly
give a key two names while saving it.
`fsGroupChangePolicy: OnRootMismatch` preserves private permissions on remount.
The server Deployment stops the old Pod before starting the new one. The server
and dispatcher have separate Kubernetes accounts for computer operations. The dispatcher
gets `pods/exec` from a separate role. Kubernetes checks the account, pod name and
container on each exec request, using a policy for the release namespace. A second
policy reserves those pod names for the computer controller and checks the pod's
Sandbox ownership, container and storage. Installing these policies needs Kubernetes
1.30 or later and permission to create admission policies and their bindings.
Projection workers have no Kubernetes role or mounted account token.
The Memory worker builds its read tables and checkpoint in `opencrane_memory`.
The server and dispatcher use that schema for Memory and keep their ordinary
read tables in `public`. Restore compares the public tables and rebuilds the
Memory tables from the saved events and keys.

Helm values, logs and saved events do not carry these key bytes. The database
backup contains readable text from the Memory search table. The backup Job reads
both folders and encrypts them in the set. The restore Job writes both folders
before the server can mount them for reading. The Memory worker remains stopped.

## Default render regression

`chart-render-fixture.mjs` renders the current chart and extracts the original from commit
`8b5e2dec78f1ba6769a12662848fa6c640068471` with `git archive` and tar. It compares
rendered resources with that chart outside member key storage and worker permissions.
The expected worker and OpenFGA Deployments use `Recreate` to stop old Pods before
starting replacements. The comparison retains all other deployment fields.
The expected computer adds the separate 8 MiB memory volume at `/run/computer-web`.
The comparison still checks every field of that computer, including all other
volumes and its read-only root filesystem. Mutation checks change the web mount,
volume size, root filesystem and server settings; each change is detected.
Separate checks cover the claims, mounts, roles and policies. The explicit stub
render matches the current default byte for byte. Keep the original commit
available when running the package tests.

## Optional hosted ChatGPT link

Leave `models.chatGptLinkSecret` empty until the operator has an approved registration.
Use provider mode with `exposure.public.enabled` and the registered HTTPS sign-in
origin. Local HTTP callbacks are unsupported. This setting does not open an ingress.
Set the value to the name of a dedicated Kubernetes Secret
with a single `config.json` key. Before Helm starts, the installer checks for a
nonempty key using a presence marker. The models process validates its contents.
Follow the
[client configuration contract](../../libs/models/main/README.robot.md#chatgpt-account-linking)
and use `/var/lib/opencrane/chatgpt-secrets/keys` as its directory. The chart sets
`CHATGPT_LINK_CONFIG_FILE` only on the models container. Allow the public callback
path through the existing HTTPS origin. Exclude query strings from access logs.

The encrypted grants live on a dedicated persistent claim and are outside pilot
backups. Keep the registration and encryption key separate from application values.
Removing the option can delete the claim when Helm updates the installation.
Members must reconnect after a restore or loss of the grant files. See
[chart setup](chart/README.md) for the mount and lifecycle.

## Connected model provider

[PackageMode and PackageModels](model-settings.types.ts) supply the live installer and
[provider checks](model-settings.ts) with the same choices for `models.mode`.
Use `stub` (default) or `provider`. Preflight and Helm refuse other
values. Stub mode does not install the provider key volume. Provider preparation
writes no fallback key or local stub settings. The launcher starts managed routing
before setup. Both server and models read `PACKAGE_PROVIDER_MODE` so the
workspace can explain when a provider still needs to be switched on.
The provider-mode server Deployment uses `Recreate`. Its one models process
holds the budget lock for its lifetime. An update stops that Pod before starting
its replacement, which takes the lock before reporting readiness. This includes
the computer-gateway update during a fresh install.

Provider mode creates a 1 GiB `provider-secrets` PVC. The startup permission check
and server mount it read-write; models mounts it read-only. The server and models
receive `PROVIDER_SECRETS_DIR=/var/lib/opencrane/provider-secrets/keys`. The Pod uses
`fsGroupChangePolicy: OnRootMismatch`. Keep the volume root group-managed so a
remount preserves private children. Before either process starts, the init check
repairs the keys directory to 0700 and each regular key file to 0600, owned by uid
1000. It refuses symlinks, hard links and unexpected file types. Workers, bootstrap,
website, scanner and backup Jobs never mount this volume. Key backup and recovery
remain outside this slice; restoring events alone does not restore credentials.

The models container receives `PACKAGE_PROVIDER_MODE=1` and skips its local stand-in.
Every model mode runs the routines projection, which keeps the routine read tables
current for removal reviews and default-model selection. Routine execution stays
disabled unless explicitly enabled. Scheduled backups wait for its checkpoint
and pause and resume it with the other read tables.

Sign in as an admin or owner and open Settings, then Models. Create an OpenAI
connection, save its private key, check reachability and agree to one paid test.
Before clicking Select, check [the saved default](../../libs/protocol/models/chat-default/src/setup.ts).
An empty list or a temporary 503 can clear when the worker catches up. A malformed
position ends the journey without a click.

Enable the chat model, select the chat default, pause new calls and switch on member
chats. The server still checks current access, saved verification, explicit default
selection and drained calls. A missing key prevents dispatch.
Keys are never read back. Keep them out of values, environment settings, arguments
and receipts.

For free packaged qualification, set `models: { mode: provider, qualification: true }`
before private preparation. This starts a separate `model-qualification` Deployment
and ClusterIP service running `model-stub.ts`. The only upstream is
`model-qualification:43003`; the launcher refuses any other destination or fallback
key. Preparation writes a random synthetic credential to the private
`model-qualification-key` file and a separate `model-qualification` Secret. Only the
stand-in mounts that Secret; runtime file Secrets contain no copy. The stand-in
requires its credential and returns 401 for every wrong or missing key. Its network
policy permits requests only from the server Pod and denies outbound traffic.
The synthetic credential still goes through Settings and ordinary provider custody.
Installation requires the fixed upstream in the runtime Secret. It uses its own
fleet marker to refuse ordinary provider mode before Helm and to mark the models
container, even when preparation was unmarked. An unmarked installer refuses a
fleet-prepared runtime Secret. `DEV_REAL_PROVIDER` stays unset during qualification.

Both provider journeys check the running models process and the free stand-in before
opening Settings. The runner keeps the screenshots and result in the claimed slot's
`package-provider-journey` directory, or `package-budget-journey` for the budget checks.

Invited test accounts start single sign-on from their invitation. Each person enters a
display name and clicks **Accept invitation**. The runner checks the join receipt and
lets the invitation page wait for membership before it follows the survey route.
The browser checks replies from all signed-in accounts before navigation. An unfinished
inspection fails after 30 seconds even if the page about to navigate is already idle.

Without `--budget`, `provider-journey.test.mjs` leaves a new member on the welcome
page after they approve their persona. At 1280 and 390 px, `first-reply-journey.ts`
checks that **Personal chat needs a model** asks the member to contact an admin and
offers **Check again** and **Message a colleague**. The notice replaces session
navigation, the transcript and all welcome and chat controls, including file uploads.
The separate admin's invitation omits a personal assistant. After skipping
welcome, the admin follows **Message a colleague**, chooses the test member and
checks that the direct message box is editable without sending anything.

The owner approves their own persona and follows **Set up a model** from welcome to
**Models & providers**. After enabling member chats, **Return to welcome** takes the
owner back to finish welcome. With `--budget`, the owner opens **Models & providers**
from the organisation overview and connects the provider before the member finishes welcome.
The runner scopes key entry and actions to the open, named dialog, waits for the named
step and uses an enabled Check
status control while the original change is applying. A disabled control does not
stop the runner from following automatic advancement to the next step. Closed replacement dialogs are not
key-entry targets. Verification and model-selection status reads use that same
open dialog even when a background provider row also offers Check status.
The verification driver waits for the selected provider's command response before
reading the saved outcome. Both requests must succeed and the outcome must match.
Model selection follows the Access heading when the saved models advance automatically.
The setup driver keeps the expected next heading in its click target too. If
automatic advancement removes Check status while the pointer moves, Playwright
can finish on that heading instead of waiting for the old button. The next-step
and visible-key assertions still apply at both widths.
`journey-provider-settings.test.ts` reproduces that pending creation and key-save
path in Chromium at 1280 and 390 px. `journey-pilot-browser.test.ts` checks mobile
sign-in with an open request and provider status reads after submission. The live journey saves
both new-key form screenshots before typing, checks the browser refusal, and
confirms HTTP 401 for that same synthetic wrong credential from the server Pod.
The private probe passes the credential through stdin and records only its status.
It reads the native Fetch response's numeric status; the browser request API has
a different status method. `journey-provider-probe.test.ts` checks the native 401 response
and runs the packaged driver with unavailable pod details. The driver must stop before it
launches Chromium and keep the test key out of the failure report.
The runner waits for the model answer to appear before capturing either width. It
waits for the background worker to save the first chat default, then clicks
Select chat default in Settings once. It waits for the explicit choice to be
recorded before starting the drain.

In the journey without `--budget`, the member clicks **Check again** on the same page
at 390 px after the owner switches on member chats. The member follows **Continue with
your assistant**, finishes welcome, then follows **Start a new chat**. The runner counts
the member's message requests from before provider setup until both reloads finish.
Checking again and finishing welcome must leave the stand-in's request count unchanged
and send no chat message. The member sends one message. The runner checks that the stand-in
received a request and that the same conversation shows the prompt and finished reply exactly once.
It checks both again after reloading at 1280 and 390 px. Extra sends fail the test.
Before recreating the server Pod, the driver checks outstanding replies and navigates
each signed-in page to `about:blank`. This stops approval polls during the deliberate
outage. It checks replies received during navigation too. After the restart it uses
the same member session and reply collector to check a new chat at each width.

`provider-journey-coverage.ts` requires the owner's page to show the provider setup replies
and both the owner's and the member's pages to show their persona approval and welcome saves.
The invited admin and member must each supply inspected 2xx browser replies for
`POST /members/join` and `GET /api/onboarding/entry`.
The member's page must supply at least two inspected 2xx responses to `GET /api/chat`, three to
`POST /api/conversations/:id/messages` and two to `GET /api/conversations/:id/messages`.
The offline Chromium fixtures in `journey-first-reply.test.ts` also check that the helpers
catch premature welcome, transcript or upload controls, an automatic or duplicate send,
a changed conversation and missing or repeated messages.

The driver checks the invitation receipt with [Protocol](../../libs/protocol/people/members/src/members.ts)
after inspecting the original body for disclosure. Require a new membership for
the invited member. Reject an invalid member ID before recording the receipt.

The driver listens for same-origin API and invitation replies as Chromium delivers
them to the page. It reads each body when the request finishes. Chromium keeps the
bodies outside the page so that a page change does not discard them. The browser keeps up to
8 MiB per reply and 32 MiB per page for these reads. A missing or incomplete
body fails the check. The driver never sends the request again.
Before a driver navigation or reload, it waits for active API requests and their
response inspections. This includes requests that start after the page first
reports idle. At shutdown the driver blocks new API requests and finishes
checking the replies Chromium has reported. It keeps listening while it closes
the pages, their contexts and the browser. Once Chromium confirms both the page
and its listener have closed, a request with no reply may be left out. The
driver still checks a reply reported during close. An unreadable reply fails
the journey.
`journey-provider-navigation.test.ts` covers an immediate page change, a late
request before navigation, and shutdown with a finished reply, a new chat approval
poll, or an unreadable reply. Its invitation fixture uses the website's entry
check and the public conversation section names behind workspace links. The
journey must inspect all six temporary refusals before continuing.
The event-disclosure command reads the saved events inside the server Pod and
returns only the number checked. Its fixture runs the same command against a
disposable event store and requires a matching event to be refused.
The result records the current operation, a fixed expected condition and a bounded
error category on failure. If Chromium fails to read an API response,
the result includes the operation and HTTP status. It identifies the chat approval
read without its conversation ID or query. It never copies upstream exception
messages or page content. A successful result records the number of replies checked.
The claimed slot's private `browser-shutdown.log` records the failed shutdown
step and the exception class, message and stack, including causes. The driver
removes the journey credentials from these records. The public result keeps
its fixed error details.

The runtime installs Debian main `ca-certificates` 20230311+deb12u1 (GPL-2.0-or-later
packaging and MPL-2.0 certificate data), `openssl` and `libssl3` 3.0.20-1~deb12u2
(Apache-2.0 with the package's Debian main notices). Their package notices and versions
were read in the pinned Node base against the signed bookworm snapshot of 13 July
2026. The inventory and authenticated main-index list include all three. The gateway
uses `/etc/ssl/certs/ca-certificates.crt` from the image; no host trust mount is needed.
The saved-image test requires a non-empty, parseable certificate bundle. These source
changes grant no image approval; use only exact-source CI-approved images to install.

## Packaged upload services

`files.yaml` runs one MinIO StatefulSet with a 5 GiB claim and one scanner Deployment.
The Deployment starts one replacement Pod before it takes the old one offline.
The scanner Pod copies exactly three databases from its pinned engine image.
Both production launch paths use the fixed settings in `chart/scanner.conf`.
Both the engine and HTTPS wrapper mount that copy read-only. The engine listens
only on Pod loopback, disables reloads and uses a 64 MiB memory-backed temporary
folder. A network rule exposes only authenticated HTTPS on port 8443 to the server
and dispatcher Pods. Mount only the scanner config file so the image's bundled database verification
certificates remain visible. The Pod has no outbound network access or
service-account token.

`scanner.mjs` reuses the existing HTTPS service and release validation.
`packaged.mjs` verifies the approved manifest hash, release/image binding, database
file count and actual hashes before serving scans. A copy or restart cannot renew
the original list date. From 24 hours after the last verified update check, a member
can attach a file after a clean scan with `scanWarning: "outdated"`. Image parts,
screenshots and assistant files still require a current list. Infected files and
failed scans cannot enter storage or produce a `file.uploaded` event.

The `scanner` value has one field, `approvedSha`. Preflight fetches the approved
manifest hash and scanner image digest directly from a successful github.com
[packaging workflow](../clamav/README.robot.md#packaging-evidence) for the checkout's
branch and exact commit. Matching local review and values files cannot approve a
scanner. Other image roles retain the checked-in licence and source review.
`run.sh package-prepare --id <slot>` downloads the approval and image, publishes the
scanner digest and writes the private `package-values.json`. `prepare.ts` reads
`scanner-approval/signatures.json` and `scanner-approval/release.json` from that
slot. It rechecks the release before creating Secrets. A missing job output or
expired database check refuses; copies and restarts cannot renew it. The checked-in
scanner records describe the earlier review and grant no current approval.

`publish-image.py ARCHIVE HTTP_ENDPOINT IMAGE@sha256:DIGEST` publishes an OCI archive
with its exact existing digest, verifying each manifest and blob. Endpoints must
use plain HTTP with a hostname and no user details, path, query or fragment. Use it after the
normal image build, source/layer checks and licence review for application and
object-store images, and inside scanner preparation for the CI-approved archive.
For the local registry, read its existing `k3d-ocn` network address with
`docker inspect k3d-ocn-registry` and use `http://<address>:5000`. This avoids
Docker's HTTPS push negotiation and a broken host-port forward without changing
Docker daemon, network or container settings. The cluster still uses
`k3d-ocn-registry:5000` in its immutable image pins. No tag or digest is promoted
by this publisher; it transfers only the selected bytes. A missing or changed
blob refuses before its manifest can be published.

Preparation creates separate `objects` and `scanner` Secrets. The scanner Secret
contains its TLS key and certificate, public issuer trust and initial release files.
An init container copies the TLS and release files into regular files on a
memory-backed volume. The wrapper still refuses symlinks when it reads them.
The server receives the scanner CA and mounts `approved-manifests` from the
`scanner-config` ConfigMap. It reads the file before sending bytes and again
before accepting the scanner reply for storage. It uses
`https://scanner:8443/scan/upload`, with normal CA and hostname verification,
request bindings and a fresh short-lived pass per scan.

Only the storage credential sidecar mounts the object-store provisioning identity.
It creates the private `files` bucket and issues a fresh 15-minute STS credential
every five minutes. The policy permits object reads, writes, deletion and listing
only in that bucket. The server reads an atomic, memory-backed lease file and
expires it locally after at most 14 minutes from issuance start, or one minute
before the upstream expiry if earlier. STS issuance has a ten-second deadline;
shutdown cancels its socket and response body. A failed renewal leaves the previous
file intact. The [readiness probe](object-lease-ready.mjs) and Files client
both reject expired leases through `@opencrane/files-storage/lease`.
[Pilot backup and restore](pilot-storage.ts) use the same check on a separate
lease. [File storage](../../libs/files/storage/README.robot.md#storage-credentials) limits
access to those three readers. Restarting the sidecar can issue a new lease.
Failures keep only a fixed message and structured cause classification; upstream
messages, response bodies and cancellation reasons are discarded.
The server receives no provisioning credential.

### Daily scanner refresh

This command requires the server's approval-file mount and the scanner's split
Secret sources. For an older pilot, the operator first runs the guarded
[package update](#update-the-running-pilot), which installs that layout and a fresh
scanner, then installs the refresh timer. Scanner-only refresh refuses the old
layout. The update requires the installed scanner approval to have at least an hour
left so it can roll back safely. It refuses an expired approval before starting.
Scanner-only refresh can replace an expired scanner when the installed layout
already supports refresh. It changes the running scanner and its ConfigMap, not the
approval saved in the Helm revision. Once that saved approval expires, package updates
still refuse and need an operator recovery plan from a verified backup into a fresh
installation.

The operator installs the user systemd timer on the host from the worktree that
owns the running package. `DEV_STACK_ID` is the installed secondary slot. The
host account needs its usual access to GitHub, Docker and Kubernetes. Its systemd
user manager needs to stay running after logout. On hosts that stop it at logout,
the host administrator can enable lingering for that account with `loginctl`.

```sh
infra/dev-stack/install-scanner-refresh-timer.sh --id "$DEV_STACK_ID"
```

The timer runs at 00:00 and 12:00 UTC every day. It catches up on a missed run
when the user manager starts again. The 24-hour limit starts when CI checks the
virus list, so the timer leaves room for the time between CI builds. The service
runs the same command the operator can use for an immediate check. The command
uses the recorded Kubernetes target and the host account's existing GitHub CLI
login. The scanner itself has no GitHub or Kubernetes credentials.

```sh
infra/dev-stack/run.sh package-refresh-scanner --id "$DEV_STACK_ID"
```

GitHub runs scanner packaging every six hours. The command uses the newest
successful scanner run on this repository's `main` branch. The exact commit,
image digest and manifest hash must all match the approved run. A build older
than the active scanner is skipped. If the operator has an expected digest pin,
`--image IMAGE@sha256:DIGEST` requires it to match the selected approval.
This is the same CI approval the installer trusts. There is no separate signature
on the approval file.

The command checks the owning slot and Helm release. It verifies and publishes
the exact image bytes before changing anything in Kubernetes. It adds the
checked release files to the scanner ConfigMap and waits for the server to see
both manifest hashes in its read-only file. The scanner Deployment then changes
the engine image, its database copy, the hash and the matching release files
together. The HTTPS wrapper image, TLS key, trust settings and other workloads
stay in place. The server accepts both checked hashes during this change. After
the replacement is ready, the command removes the previous hash and release files
from the ConfigMap. The command checks the Deployment's identity and generation
before that removal. A different rollout stops it, leaving the approvals in place.

The service log gives `PASS` with the active pin, manifest hash, last virus list check
and the GitHub run considered. A refusal exits non-zero and names the failed step.
These commands show the time of the last and next run, its exit status and its log.

```sh
systemctl --user list-timers "opencrane-scanner-refresh@$DEV_STACK_ID.timer"
systemctl --user show "opencrane-scanner-refresh@$DEV_STACK_ID.service" -p Result -p ExecMainStatus
journalctl --user -u "opencrane-scanner-refresh@$DEV_STACK_ID.service" -n 20
```

The timer and any running refresh are stopped before removing the package.

```sh
systemctl --user disable --now "opencrane-scanner-refresh@$DEV_STACK_ID.timer"
systemctl --user stop "opencrane-scanner-refresh@$DEV_STACK_ID.service"
```

A new image changes the scanner only after approval and publication. The ConfigMap
keeps the old and new settings until the change finishes. After an interruption,
the next run checks those settings and finishes the rollout or restores the old
scanner. When the old scanner is ready again, the command restores exactly the
previous approval list and reports the failed refresh. If Kubernetes cannot confirm
the restore, the report says so and leaves the saved settings for the next run. A
newer approved release can still replace an overdue list. Uploads still require
a verified scan result, even when a member can continue with an older list.

The installer waits for the object store and scanner as well as the existing apps.

`Objects.Dockerfile` copies only the static MinIO binary and reviewed source notices;
no Alpine operating-system files enter the image. `object-notices.json` records each
embedded Go component's source, notice hash and licence. Prepare the named `notices`
build context with `python3 infra/package/prepare-object-notices.py NEW_DIRECTORY`.
The collector checks archive and notice hashes before writing complete terms.
The package inventory records the CC0 hashing part as a DFSG-free library bundled
inside AGPL MinIO, separately from OSI application approval. The scanner's 112 OS
packages match signed Debian main indexes in `scanner-debian-main.json`. Its engine
and bundled parser review reuses `infra/clamav/LICENCES.md`; UnRAR is removed before
flattening the final image.

The licence inventory lists the components found by Syft in the pinned images.
`osi-licences.json` contains the OSI-approved IDs from SPDX licence list 3.28.0
(source JSON SHA-256
`f728c534d8bd1044fc515a2ddb2292be99559021d830bfa3281be0bcd36302ee`).
The Node packages and most PostgreSQL image packages were checked against signed
Debian main indexes. The five PostgreSQL apt archive packages in the PostgreSQL
image were checked against the signed `trixie-pgdg` main index. Their exact
package records and reviewed copyright licences are in `pgdg-trixie-main.json`.
These five inventory entries have a sixth field, `PGDG`, to name their source.
The checker requires each name, version and licence to match that review. Other
Debian packages must still match Debian main. Go modules without embedded
licence metadata were checked against their source licence files. Pass Syft JSON scan paths as `ROLE PATH` pairs
to `check-licences.py` to compare a fresh scan with the reviewed inventory.
The computer image uses its existing full licence inventory in
`apps/computer/licences.json`; this package checks that file's digest and its
image pin before installation. The package pin must also match the released
computer template in `apps/computer/sandbox-template.json`. An application image
approval does not rebuild or replace that separate computer image. A computer
source change needs a rebuilt image, its licence review and updated pins before a
packaged journey can exercise it. The image record lists SHA-256 checksums of the
installed computer source. The package check compares the complete source list
and every checksum with the checkout, so two matching old pins cannot pass.
It excludes only developer guides named `README.md` under `apps/computer/src`.
The prompt guide ships with the assistant instructions and remains in the check.

The deployment build also carries Codex 0.159.2 for the private-memory native
check. `native-runtime-inventory.json` records the two Apache-2.0 npm packages,
their integrity-checked lockfile, the exact executable and launcher hashes, and
five OpenCrane AGPL helpers and their seven instruction templates.
The adapted Codex guidance keeps its Apache-2.0 licence and notice.
The package source is the existing pinned spike lockfile. The Dockerfile checks the executable hash, launcher hash and CLI version
before copying only those files. It does not copy the computer filesystem or
download anything when the native check runs. The reviewed application inventory
includes those packages. The image layer check verifies their exact executable,
launcher and helper hashes against the native inventory. `SourceReviewTests` in
`image-layers.test.py` and `native-runtime-source.test.mjs` compare the repository helpers, templates and notices with their reviewed hashes
before a build. The helper source review follows the current repository code.

## Package image promotion

`Dockerfile` accepts `SOURCE_REVISION`, the full Git commit hash, and records it as
`org.opencontainers.image.revision`. Build from that committed source with
`nice -n 10 docker build --build-arg SOURCE_REVISION=<commit> -f infra/package/Dockerfile .`.
The build runs npm at nice priority too. An absent or wrong label refuses promotion.

The [local qualification builder](../../scripts/private-memory-qualification/README.robot.md#local-qualification-image-build)
checks this Dockerfile's local image without changing its release pin or installing it.
Its `--candidate-server` gate keeps reviewed non-npm parts exact, checks declared
licences for binaries and Go modules, and checks npm
licence declarations. It does not update or approve the release inventory.

The final stage starts from `scratch` and copies the cleaned runtime filesystem.
The Node base and application copy remain build stages only. Their deleted files
are absent from every shipped layer. The final stage restores Node's entry point,
version environment variables, working directory, user and default command.
`image-layers.test.py` reads each layer from a real Docker save archive. It checks
removed paths, one layer with filesystem contents, runtime settings and required
executable files. The build context excludes `tests/events`. No
`@opencrane/test-events-*` link may remain in the runtime image.
The layer check also compares the native files with the inventory, checks the
Codex link and version from the final image without network access, imports all four
helpers, and refuses test or fixture files. Docker may also add an empty layer for `WORKDIR`:

```sh
nice -n 10 docker image save -o /tmp/package-image.tar <local-image>
PACKAGE_IMAGE_NAME=<local-image> \
  PACKAGE_IMAGE_ARCHIVE=/tmp/package-image.tar PACKAGE_IMAGE_REVISION=<commit> \
  nice -n 10 python3 infra/package/image-layers.test.py
```

All three environment variables are required; a missing archive fails the test.
The archive must identify the same image that the container checks exercise.
Pull request CI runs `nice -n 10 python3 infra/package/image-layers.test.py SourceReviewTests`
without Docker or an image archive. It checks each dev-stack exception in `.dockerignore`
against the same allowlist used for saved image layers. It requires the dev-stack folder
to stay excluded except for named files, and refuses broad exceptions. The Memory helper
is allowed because `model-stub.ts` loads it when rehearsing Recall and Remember.
The recursive import check compares the packaged TypeScript files with the source
checkout. It follows runtime imports after removing TypeScript types, starting at
both bootstrap programs, `scheduled-backup-run.ts` and `infra/dev-stack/secondary-models.ts`,
the chart’s model entry point. The backup runner, collector, source adapter and event
collector have explicit Docker context exceptions and image-file allowlist entries.
The package uses the secondary stack’s stand-in by default. Provider mode skips
that process and its relay port. Its bridge, tool-rehearsal helper, chat-link helper
and Memory stand-in ship through explicit `.dockerignore` exceptions. The launcher
and stub have entries there too.
The import check fails when a required file is missing, even if its entry point
is present. It also checks every
shipped TypeScript module for runtime imports from test folders. The existing bootstrap source suite checks that every
imported dev-stack file reachable from setup or the model has an explicit Docker
context exception and refuses test folder imports.
A separate real-image import check keeps the scanner module needed by every
projection worker in the image.

The container checks run the real bootstrap entry point in both owner modes.
The development run completes its owner subprocess and keeps its existing completion
message. The token run reports claim readiness and creates no development owner.
A read-only test loader first imports the real service packages, then supplies
made-up database, event-log, access and Kubernetes replies. Only the identity file
and service-account reads receive made-up data. The generated environment files
stay in the container's temporary filesystem. The container keeps the image's
user and entry point, has no network and mounts no host settings. Its success
requires the final owner-ready update and a checked ownership permission receipt.
The event-log fixture retains the invitation, join and ownership seed in order.
A settings refusal cannot pass. Failures withhold dependency output and fixture values.
These checks do not replace the complete Syft scan, licence review or fresh install.

The `packageImage` record and role pins in `reviewed-images.json` are the historical
licence baseline. They grant no application approval. `ci-approval.mjs` fixes the
repository to `elewa-git/opencrane-new` and the application workflow to
`.github/workflows/application-package.yml`. These are not review-file settings.
The shared transport accepts successful push, schedule or manual runs; this workflow
produces push and manual runs. Only output for the exact checkout revision and branch
grants approval. Preflight fetches it again from github.com and requires both application
roles to match its digest.
The workflow listing filters by source and branch. The consumer checks each run's completed
status and successful conclusion because GitHub's `status=success` listing has omitted a
successful exact-source run.
Local files, replacement pins and inherited enterprise GitHub routing cannot approve images.
A separate `natsCluster` review still requires three replicas and matching role bindings.

The application workflow uses standard Ubuntu runners, `contents: read` and GitHub's
built-in artifact token. It has no secret, paid cache, registry credential or fork trigger.
It checks out `github.sha` without persisted credentials and builds the package Dockerfile
with that source label. It inspects the immutable image, runs the saved-layer/bootstrap
checks and scans every shipped layer using the pinned Syft downloader. The existing
`check-licences.py` inventory and `check_package_promotion` rules must pass unchanged.
Review changed components before updating the inventory. Run
`nice -n 10 python3 infra/package/check-application.test.py` to compare the
names and versions of shipped OpenCrane workspaces with the Server inventory.
The image excludes test fixtures and copies selected Computer files without
its package manifest. The all-layer scan still checks every installed component
and its licence before approval.

`check-application.py` authenticates all three snapshot indexes named in
`package-debian-main.json`. It reads the keyring from the pinned image and requires its
reviewed SHA-256. For each index it downloads InRelease, checks its recorded checksum,
verifies it with `gpgv`, then downloads `main/binary-amd64/Packages.xz`. Both its recorded
checksum and its SHA-256 and byte count in the signed release must match. Every reviewed
and scanned Debian package/version must occur in authenticated main. It reuses the
compressed-index check used by the earlier candidate checker.

Only then does CI write `application-approval/approval.json`, binding `runId`, `revision`,
`imageDigest`, `imageId` and `scanSha256`. The artifact also retains inspection and scan
bytes. The separate `application-image` artifact holds the checked OCI archive. Outputs
expire after one day. Run the workflow again if output expired; local candidates do not
substitute. Package preparation downloads both exact-source approvals and images through
the shared scanner fetch path, pinned to github.com, and publishes their exact digests
only to the existing development registry. No public image is published.

The runtime requires a source-bound all-layer scan. Its 91 Debian package versions
were checked again against authenticated main indexes; `package-debian-main.json`
records their signed index hashes. Publication uses the existing local registry;
fresh-install qualification remains separate. R3 approval is separate. Unknown licences or open
Critical/High findings also block qualification. The
[first image receipt](../../docs/process/p5-4-images1/receipt.md) records the original refusals.
The [layer receipt](../../docs/process/p5-4-images2/receipt.md) records the flattened local
build. The [bootstrap receipt](../../docs/process/p5-4-images3/receipt.md) records
the local import fix and synthetic setup checks. The
[candidate receipt](../../docs/process/p5-4-images4/receipt.md) records a separate
455-component inventory and authenticated Debian-main evidence. Its inventory uses
the checksum of the unchanged approved list plus three additions and two removals.
The candidate checker compares the reconstructed list with the actual all-layer scan.
It checks saved image, source, scan and notice checksums, the image configuration and
index, Debian signatures and every installed package/version pair. Run it with:

```sh
nice -n 10 python3 docs/process/p5-4-images4/check-candidate.py /tmp/p5-4-images4
```

The directory must contain the files named in `candidate.json`. Missing or altered
bytes refuse with fixed error text. The original `notices.json` retains all 43
Node section checksums and their earlier NOT RUN status.
The [Node declaration record](../../docs/process/p5-4-images5/node-notices.json)
adds individual reasons against those same checksums, without changing the original.
Its checker first runs the candidate check, then checks the full notice, sections,
licences and reasons. Fixed component and licence pairs identify every grant under
its reviewed notice checksum, including both preamble grants. All ten unresolved
section and name pairs must appear exactly once with BLOCKED status and a reason.
The compressed `node-LICENSE.gz` beside it contains the actual
archived notice bytes for licence fixtures; it is not shipped in the runtime image.

```sh
nice -n 10 python3 docs/process/p5-4-images5/check-node-notices.py /tmp/p5-4-images4
```

This record checks Node declarations only. Unresolved references remain BLOCKED;
a passing check does not approve their licences or prove they are absent at runtime.
NAIST dictionary and HPND sell-variant terms are accepted only for the exact ICU
section and named components. Application and general bundled checks are unchanged.
Other bundled declarations, including Go, kubectl, agentgateway and Corepack's own
bundled dependencies, remain outstanding. A passing inventory or Node comparison
is only part of image review. Approved pins and licence rules are unchanged.
Registry publication, promotion, vulnerability clearance and fresh R3 installation
remain NOT RUN.

The separate [libtabe attribution record](../../docs/process/p5-4-images10/libtabe.json)
checks only `libtabe Chih-Hao Tsai attribution`. Its complete ICU licence and version
header match Git and the signed Node source archive. Copyright and contact details
give no grant. The neighbouring BSD grants name other holders and do not establish
permission for Tsai's contribution. The record stays BLOCKED with the missing proof
stated. Seven references remain unresolved; no licence allowance changes.

```sh
nice -n 10 python3 docs/process/p5-4-images10/check-libtabe.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

This reuses the signed release/tag, official Node binary, Debian main and archived
Dockerfile checks, and checks every candidate layer. A passing comparison approves no grant.
The [receipt](../../docs/process/p5-4-images10/receipt.md) explains the exact files
and limits. `scripts/p5-4-images10.test.mjs` runs offline Python fixtures through the
existing CI test list. Historical records, checkers, pins and promotion gates stay
unchanged. Complete licensing, vulnerability clearance and fresh/live approval remain
outstanding.

The separate [PCRE record](../../docs/process/p5-4-images6/pcre.json) resolves only
`V8 PCRE test suite` by reviewing the actual source file's embedded BSD-3-Clause
terms for Cambridge and Google. It keeps the historical ten-reference checker and
records unchanged. It makes no claim that source, compiled or bundled test copies
are absent. The full source fixture keeps the actual attribution, conditions and
disclaimer. Distribution materials must keep these terms if code is shipped.

```sh
nice -n 10 python3 docs/process/p5-4-images6/check-pcre.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

The first directory contains the unchanged candidate evidence. The second contains
the five upstream files named in `pcre.json` and an `upstream` Git repository with
commit `bd96dfbf0361576724b65322046e2ca9f9609cb9`. The checker verifies the signed
Node release checksums and Git tag using the recorded upstream release keyring.
It compares the Git source, version header and notice with the reviewed bytes, then
checks the official binary archive, candidate binary, all shipped layers and archived
Dockerfile. The source tarball omits this test file; its absence grants no approval.
The [receipt](../../docs/process/p5-4-images6/receipt.md) gives source links and limits.
This check resolves only its named reference. Other references and bundles,
vulnerability clearance, source-bound R3 approval and publication remain
outstanding. No approved image, inventory or binary pin changes.

The separate [Valgrind record](../../docs/process/p5-4-images7/valgrind.json) resolves
only `V8 Valgrind client API`. It reviews the full header and adjacent `LICENSE`
from that same signed Node release and Git commit. Both files contain the same
Julian Seward grant. Its BSD-style four conditions match SPDX `bzip2-1.0.6`.
This DFSG-free term is accepted only for the exact header bundled inside Node/V8;
it is not added to the OSI list or general bundled allowances. The record gives
the full reason, including attribution, honest origin, marked changes and no
endorsement. The GPL notice explicitly describes the rest of Valgrind.

```sh
nice -n 10 python3 docs/process/p5-4-images7/check-valgrind.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

The checker reuses the signed release/tag and official binary checks above. It
also requires both Valgrind files in the release archive to match Git and the
reviewed checksums. Missing source cannot prove compiled or bundled absence.
The compressed fixtures keep the complete header and licence text. The candidate
check still reads every shipped layer and the archived Dockerfile. The
[receipt](../../docs/process/p5-4-images7/receipt.md) records checks and remaining
coverage limits. Historical records and PCRE's separate resolution are unchanged.

The separate [Wasm API record](../../docs/process/p5-4-images8/wasm.json) resolves
only `V8 Wasm C/C++ API` from the complete Apache-2.0 terms in
`deps/v8/third_party/wasm-api/LICENSE`. Its two headers add no further grant or
attribution. `README.v8` identifies Apache 2.0 and says it is shipped. The pinned
API directory has no NOTICE file. The record retains the complete licence and
headers in compressed fixtures; recipients of distributed code still need the
full terms, marked changes, relevant source attribution and any supplied NOTICE.

```sh
nice -n 10 python3 docs/process/p5-4-images8/check-wasm.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

This checker reuses the signed release/tag, official binary and all-layer checks.
All four API files must agree between Git, authenticated release source and the
reviewed checksums. Missing files prove no compiled absence. The
[receipt](../../docs/process/p5-4-images8/receipt.md) records its own checks and limits.
The historical ten-reference validation and PCRE/Valgrind records stay unchanged.
Seven references, Corepack/Go/kubectl/agentgateway bundles, vulnerability clearance,
exact-source R3 approval and publication remain outstanding.

The [Corepack inventory](../../docs/process/p5-4-images9/inventory.json) adds exact
file and launcher-link comparisons for Corepack 0.34.6. Its compressed source
fixture retains all 54 files. The compressed range list accounts for all 967,004
bundle bytes, including generated helpers, dependency labels and inline attribution.
The checker verifies the compressed range file's checksum before decompressing it.
Loading, decompression and parsing failures return fixed error text without local paths.
The [receipt](../../docs/process/p5-4-images9/receipt.md) explains every table column.

```sh
nice -n 10 python3 docs/process/p5-4-images9/check-corepack.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

The same saved signed Node evidence supplies Git, release source and official
installed copies; the candidate comparison checks every layer, including hidden
or additional copies. Observed module versions and patched cache labels do not
prove complete source ancestry. All dependency grants remain BLOCKED, including
Undici's embedded llhttp Wasm and the retained inline MIT claims. Corepack's own
MIT declaration grants no blanket approval. Historical resolutions, approved
inventory and runtime pins are unchanged. Promotion still refuses exact-source R3.

The separate [is-windows review](../../docs/process/p5-4-images11/grant.json)
checks version 1.0.2 against immutable upstream source and the complete MIT grant.
It checks the exact text changes into the bundled module and the copied author notice.
The earlier inventory keeps its original BLOCKED rows. This later review accepts
only that module's grant; complete terms must accompany image distribution.
The other 20 dependencies, embedded Wasm, unknown ranges and historical references stay
blocked. The [receipt](../../docs/process/p5-4-images11/receipt.md) records the limits.

```sh
nice -n 10 python3 docs/process/p5-4-images11/check-is-windows.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

This reuses signed Node, all-layer candidate and Corepack inventory checks.
`scripts/p5-4-images11.test.mjs` runs offline Python fixtures in the existing CI glob.

The separate [ms review](../../docs/process/p5-4-images13/grant.json) checks
version 2.1.3 against upstream Git commit `1c6264b795492e8fdecbc82cb8802fcfbfc08d26`.
Its reviewed text changes must reproduce every ms range in the earlier inventory.
The complete Vercel MIT licence stays with the source and package metadata fixtures.
The bundled module has no licence notice; complete terms must accompany distribution.
The checker reuses the signed Node, official archive and all-layer comparisons unchanged.
Other dependency decisions, vulnerabilities and exact-source R3 remain separate blockers.
The [receipt](../../docs/process/p5-4-images13/receipt.md) records the local checks.

```sh
nice -n 10 python3 docs/process/p5-4-images13/check-ms.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

`scripts/p5-4-images13.test.mjs` runs its offline refusal fixtures in the existing CI glob.

The [kubectl record](../../docs/process/p5-4-images12/build.json) binds the saved
binary hash, archived Dockerfile, reported Go compiler, 89 module rows and build
settings. It preserves `(devel)` versions and requires the exact replacements;
none are reported. The scan also lists the Go standard library as its 90th row.
The complete Go project BSD-3-Clause notice, patent grant and amd64 runtime MIT
attribution match the official Go 1.26.8 source archive. The checker verifies the
archive's retained detached signature with `gpgv` and the retained Google public key.
It requires the exact signing and primary key fingerprints recorded in `build.json`.
It also checks the fixed archive checksum. Debian signature checks authenticate only
Debian packages. They do not authenticate Go source.
The Go archive signature does not prove which source produced kubectl.

```sh
nice -n 10 python3 docs/process/p5-4-images12/check-kubectl.py \
  /tmp/p5-4-images4 /tmp/p5-4-images12/go1.26.8.src.tar.gz
```

The checker uses installed GNU objcopy to read `.go.buildinfo`; it never runs
kubectl. The [receipt](../../docs/process/p5-4-images12/receipt.md) records source
links and proof limits. Third-party module grants, agentgateway, complete kubectl
approval and promotion remain BLOCKED. The existing CI glob runs offline fixtures
through `scripts/p5-4-images12.test.mjs`.
No promotion gate, approved inventory, runtime dependency or pin changes.

## Public-address sign-in hardening

`exposure.public` defaults to `{enabled: false, host: "", tlsSecret: ""}`. Choosing
`enabled: true` requires a plain DNS hostname and a Kubernetes TLS Secret name.
This mode prepares production sign-in and token ownership only. It creates no
Ingress, Gateway, LoadBalancer, NodePort or public listener. Every Service remains
ClusterIP. DNS, the HTTPS proxy and its certificate are configured by hand on the prepared host. The legacy
`ingress`, `loadBalancer` and `funnel` flags always refuse, including in this mode.
Never use Tailscale Funnel.

Set `PACKAGE_PUBLIC_SETTINGS_FILE` to the path of a private JSON object containing
single-line environment settings. Keep the file outside the repository with mode
0600. Preflight refuses unless these settings hold:

| Setting | Required value |
| --- | --- |
| `OIDC_EXPECTED_ORG_ID` | Non-blank organisation id |
| `NODE_ENV` | Exactly `production` |
| `OIDC_COOKIE_SECURE` | Exactly `true` |
| `OIDC_REDIRECT_URI` | Exactly `https://<host>/auth/callback` |
| `OIDC_EXTRA_IDENTITIES` | Absent, including no empty value |
| `DEV_OWNER_EMAIL` | Absent, including no empty value |
| `DEV_OIDC_CLIENT_SECRET`, `OIDC_CLIENT_SECRET_ENV_VAR`, `OIDC_CLIENT_SECRET_FILE` | Absent. Only the server reads the sign-in Secret. |

Preparation reads the existing secondary development sign-in setup in read-only
mode. It generates local credentials, removes the development identity exception
and applies these checked settings. The public app credential lives in
`package-sign-in` and only the server container receives it. This is still a spare-slot development package;
it is not a hosted identity provisioner. No sign-in organisation or instance setting
is changed by this preparation mode. The installer checks the saved runtime Secret
and the bootstrap Secret's overrides against the same rule before any Helm command.
Changing the private file alone cannot conceal unsafe saved settings.

Generate the first-owner token with the existing installation command from a private
terminal, with capture disabled. Use silo `dev` for this local package and a private
`BOOTSTRAP_TOKEN_FILE` outside the repository. Add that file's path as
`BOOTSTRAP_TOKEN_FILE` in the private settings JSON. Never put the token in that
JSON, Helm values, arguments, URLs or receipts. The
[server's token instructions](../../apps/server/README.robot.md#first-owner-bootstrap-12)
cover generation, expiry and claim refusals.

Preparation copies only the token hash record into the runtime-files Secret.
The server receives a private memory directory owned by its Unix account, with
mode 0700 and a mode-0600 token file at
`/var/lib/opencrane/bootstrap/token.json`. The setup job starts the projections and
opens the server without creating a development owner. A person signs in at
`/claim` and submits the token through the existing claim screen. One event creates
the owner. A second submission refuses with `token_used`; membership history also
prevents reopening the claim after a Pod restart. Losing the token file does not
reset ownership.

Use the same `PACKAGE_PUBLIC_SETTINGS_FILE` path for preparation, preflight and
`run.sh package-up --id <slot>`. A fresh live qualification must use a tailnet-only
test hostname and a self-signed certificate, real sign-in in the test organisation,
chat at 1280 and 390 px, a wrong-organisation refusal and token reuse refusal.
Source tests do not qualify this journey. Keep screenshots and safe logs before
`package-down` and `down.sh` remove the slot.

## Customer sign-in setup

`setup.ts <values-file> <settings-file>` prepares the files consumed by `prepare.ts`
and package preflight. It does not install a host, configure DNS, obtain a certificate
or register an OIDC app. The prepared host supplies those parts and its existing
package launcher. The [manual HTTPS guide](HTTPS.md) gives
one Debian Nginx and Certbot path, using the private web forwarder as its upstream. The command uses no development-stack imports or provider APIs.

The private JSON values already select `exposure.public.enabled: true`, the customer
hostname and the manually managed TLS Secret name. Public Services remain refused.
The settings JSON is an owned, regular mode-0600 file in an owned mode-0700 directory
outside the checkout. It contains these existing package settings:

```json
{
  "OIDC_ISSUER_URL": "https://identity.example.test",
  "OIDC_EXPECTED_ORG_ID": "CUSTOMER_ORGANISATION_ID",
  "OIDC_CLIENT_ID": "CUSTOMER_WEB_APP_ID",
  "PACKAGE_OIDC_CLIENT_SECRET_FILE": "/private/customer-client-secret"
}
```

The sign-in app registers exactly `https://<customer-host>/auth/callback` and
`https://<customer-host>/` as its callback and sign-out addresses. Its private
credential stays in the separate file; preparation applies the existing ownership
and mode checks. Local qualification uses silo `dev`; another prepared host includes
its `SILO_ID` in the settings JSON.

Setup writes production mode, Secure cookies, both exact redirect addresses and
`BOOTSTRAP_TOKEN_FILE` into the settings. The existing public-settings guard refuses
development identity exceptions, even empty ones. Setup reuses the server's token
generator. Only its expiring hash is saved as `bootstrap-token.json`, beside the
settings file. `tenant-setup.json` records the checked settings for safe reruns.
Neither file contains the token. Only a terminal receives the token and claim link,
on separate lines, once. Capture and terminal recording must be disabled.

An identical rerun reads and checks the existing files without rewriting them.
Changed settings, concurrent setup and an incomplete setup with an existing hash
are refused. No rerun rotates credentials or resets application data. If the first
run is interrupted after token creation, an operator must investigate; setup does
not replace that credential. Lost and expired tokens follow the existing server
bootstrap procedure, and an existing owner always prevents another claim.

On a claimed local slot, the ordinary package commands consume the generated files:
`PACKAGE_PUBLIC_SETTINGS_FILE` names the same settings file for `prepare.ts` and
`run.sh package-up --id <slot>`. Private preparation receives the values filename
once, either as its argument or through `PACKAGE_VALUES_FILE`. A fresh package
still requires exact-source CI image approvals. No public listener is added by
these commands; the qualification browser uses the existing local HTTPS stand-in.

The source checks run with `nice -n 10 node --experimental-strip-types --test
infra/package/setup.test.ts`. They cover the pins, refused exceptions, safe reruns,
changed settings, interruption and output capture. Terminal refusal tests check
`organisation_missing`, `settings_file` and `setup_running` reason codes and safe
messages. Each typed refusal retains its original cause. The structured logger
writes to stderr and serialises only fixed classifications and system error codes;
validation messages, stacks, private paths and settings are never logged. A setup
lock left by an interrupted process needs operator inspection before removal.

## Pilot switch-over

Use the [pilot operator guide](PILOT.md) for the checklist. These commands are
for the owner or orchestrator. Run from the retained checkout of the CI-approved
revision chosen for the rehearsal. Keep the demo revision, data
location and start command in a mode-0700 `PRIVATE_DIR` outside the checkout.
Put its restart command in `$PRIVATE_DIR/restart-demo.sh`. It uses the saved
data and revision without a fresh reset. Read the current mapping with
`tailscale serve status` and set `PILOT_DEMO_TARGET` to the demo’s expected
loopback URL. The switch command saves that URL once in
`$PRIVATE_DIR/demo-serve-target`. It checks the URL against the live Serve
configuration.

```sh
TAILNET_HOST=$(tailscale status --json | jq -er '.Self.DNSName | rtrimstr(".")')
export PRIVATE_DIR PILOT_DEMO_TARGET DEV_STACK_ID
```

Create a separate Zitadel web app
in the approved organisation with authorization code flow and client secret
POST authentication. Enable verified email claims. Register exactly
`https://<tailnet-host>/auth/callback` and `https://<tailnet-host>/` for the
sign-in and sign-out redirects. Retain its client credential in a private
mode-0600 file. Keep the demo app and its redirects available for rollback.
Use the same issuer and organisation for the initial owner, invited members
and the separate owner test account. Keep that test account's email in the
private handoff.

Claim an unused slot using `infra/dev-stack/claim.sh` and export the returned
`DEV_STACK_ID`. The preparation command still needs the slot's ordinary
secondary Zitadel metadata. If it has never been set up, run the existing
`node --experimental-strip-types infra/dev-stack/zitadel-setup.ts` with that
slot and the approved setup credential path before preparing the package.
Public-address preparation subsequently reads the secondary configuration
without writing to Zitadel.

Run `infra/dev-stack/run.sh package-prepare --id "$DEV_STACK_ID"`. Use the
generated mode-0600 `package-values.json` under the claimed slot directory.
Leave the generated pins and Secret names in place. Set the following keys,
replacing the sample hostname with `TAILNET_HOST`:

```json
{
  "models": { "mode": "provider" },
  "exposure": {
    "ingress": false,
    "loadBalancer": false,
    "funnel": false,
    "public": { "enabled": true, "host": "node.tailnet.ts.net", "tlsSecret": "pilot-tls" }
  }
}
```

The existing `public` switch enables hardened sign-in. It creates no network
listener. The chart currently validates the `tlsSecret` name only. Tailscale
Serve obtains the certificate and terminates HTTPS on the host. Keep standalone
PostgreSQL and one NATS server for the built-in 02:00 UTC backup. The ordinary
source values omit `pilotRestore`.

Generate the token as in [Public-address sign-in hardening](#public-address-sign-in-hardening).
Create the mode-0600 settings JSON separately. Replace every sample ID,
hostname and path:

```json
{
  "NODE_ENV": "production",
  "OIDC_EXPECTED_ORG_ID": "PILOT_ORGANISATION_ID",
  "OIDC_CLIENT_ID": "PILOT_WEB_APP_CLIENT_ID",
  "OIDC_COOKIE_SECURE": "true",
  "OIDC_REDIRECT_URI": "https://node.tailnet.ts.net/auth/callback",
  "OIDC_POST_LOGOUT_REDIRECT_URI": "https://node.tailnet.ts.net/",
  "BOOTSTRAP_TOKEN_FILE": "/private/pilot/first-owner.json",
  "PACKAGE_OIDC_CLIENT_SECRET_FILE": "/private/pilot/oidc-client-secret"
}
```

`PACKAGE_OIDC_CLIENT_SECRET_FILE` is a preparation-only key in that JSON. It
requires an absolute path and the matching `OIDC_CLIENT_ID`. The credential
file must be a regular file, with mode 0600 and owned by the operator.
Preparation refuses a symbolic link and checks the file it opened. Only the
server’s sign-in process reads the credential from the `package-sign-in`
Secret. If the path setting is absent, preparation uses the secondary app
credential for public sign-in.

Export `PACKAGE_PUBLIC_SETTINGS_FILE` as the path to the JSON. Set `values`
to the private values path. Use the positional path with `prepare.ts` and
leave `PACKAGE_VALUES_FILE` unset when using this form:

```sh
node --experimental-strip-types infra/package/prepare.ts "$values"
infra/dev-stack/run.sh package-up --id "$DEV_STACK_ID" --values "$values"
infra/dev-stack/run.sh package-check --id "$DEV_STACK_ID"
```

If the disk check refuses, follow [Host disk protection](#host-disk-protection).
Record the documented local exception if authorised for this box. Do not
change swap or crash-dump settings as part of the route switch.

Use systemd to keep `infra/package/forward.sh` running from this checkout with
the claimed `DEV_STACK_ID`. The unit restarts on failure and after reboot.
The unit runs as the account that runs the switch, so the switch can check its
listening process. `PILOT_FORWARD_UNIT` holds the unit name for rollback.
The loopback port is 25106 for slot 1 or 25206 for slot 2.

The switch command checks the configured host against this device’s tailnet
name. It checks both installed sign-in redirects and checks foreground and
background sessions for Funnel. It accepts only the expected root HTTPS
proxy with a TCP HTTPS listener on port 443. It reads `/auth/me` and checks
that `kubectl` owns the listening socket, was started from this checkout and
uses the checked cluster and namespace. The forwarder uses a private copy
of the connection settings for its identity check and listening process.

The command checks the listener again just before it writes. Tailscale's
local API applies the write only if the configuration still matches the
version the command checked. A repeat after a successful switch keeps the
saved demo target. If a write or confirmation is uncertain, the saved demo
recovery below returns the route to the demo.

On this box `sudo -v` needs a terminal. The switch uses `sudo -n`, which
refuses a password prompt. The operator can skip `sudo -v` when sudo needs
no password for the local API request through `curl`.

```sh
sudo -v &&
  node --experimental-strip-types infra/package/pilot-route.ts switch "$values"
```

Check the actual certificate and route from a connected device. A device off
the tailnet should be unable to open it. The pilot uses
[Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)
without Funnel. The first-owner token goes in the claim form.

### Roll back the pilot route

If a switch reports that it could not confirm the write or the new mapping,
stop inviting people and keep the saved route file. Use the guarded
`pilot-route.ts restore` block below if the demo is running. If the guarded command reports a changed
or unexpected Serve configuration, keep the forwarder running and inspect
`tailscale serve status --json` with the operator who owns the current routes.
If the only entry is the expected pilot root and its HTTPS listener is
missing, the operator can restore the saved HTTPS root from a terminal after
other operators have stopped changing Serve:

```sh
saved_demo=$(cat "$PRIVATE_DIR/demo-serve-target") &&
  sudo tailscale serve --bg --https=443 --set-path=/ "$saved_demo" &&
  node --experimental-strip-types infra/package/pilot-route.ts check-demo
```

An unrelated route or Funnel needs the operator who owns it to resolve the
conflict. Use the guarded restore block after checking the demo.
A refused recovery leaves the current configuration in place.

When the demo is still running, restore the saved root HTTPS handler and
stop the pilot forwarder after the mapping is back. Run these commands from
the same checkout with the same `PRIVATE_DIR` and `DEV_STACK_ID`.
Rollback treats `localhost` and `127.0.0.1` on the same port as one address.

```sh
sudo -v &&
  node --experimental-strip-types infra/package/pilot-route.ts restore &&
  sudo systemctl stop "${PILOT_FORWARD_UNIT:?Set the pilot forwarder unit}" &&
  node --experimental-strip-types infra/package/pilot-route.ts check-demo
```

When the demo has stopped, remove only the pilot’s root HTTPS handler,
start the previous demo from its saved data, and then restore the mapping.

```sh
sudo -v &&
  node --experimental-strip-types infra/package/pilot-route.ts pause &&
  sh "$PRIVATE_DIR/restart-demo.sh" &&
  node --experimental-strip-types infra/package/pilot-route.ts restore &&
  sudo systemctl stop "${PILOT_FORWARD_UNIT:?Set the pilot forwarder unit}" &&
  node --experimental-strip-types infra/package/pilot-route.ts check-demo
```

The last command checks that Serve reports the original demo URL. Check
sign-in and a reply from the tailnet. The saved pilot data stays in its own
installation.

## Pilot backup and recovery commands

Set `source_namespace="opencrane-package-$DEV_STACK_ID"` and
`SOURCE_CONTEXT` to the source context. Set `SOURCE_KUBECONFIG` to the
source connection file for the export. Check `pilot-backup` reports schedule
`0 2 * * *`, time zone `Etc/UTC` and `suspend=false`. Check the controller
created a successful Job after the latest scheduled time. The
[scheduled backup instructions](#scheduled-pilot-backup) show the Job checks,
manual run and catalogue commands. Check `show` for the chosen `BACKUP_ID`
before using it. The archive's companion file records the source cluster ID,
namespace name and namespace ID so import can refuse the source installation.
The backup encryption key has its own copy in the operator's secret store.
The backup set contains encrypted member keys. Recovery also needs the current Memory
encrypted key archive and its event metadata. That separate copy uses the same
backup encryption key and stays in trusted private storage. It is exported after the source has stopped, as
described in [Current Memory deletion evidence](#current-memory-deletion-evidence).

```sh
(
  set -eu
  umask 077
  archive="$PRIVATE_DIR/pilot-backup-$BACKUP_ID.tar"
  source_cluster=$(kubectl --kubeconfig "${SOURCE_KUBECONFIG:?Set the source connection file}" \
    --context "${SOURCE_CONTEXT:?Set the source context}" \
    get namespace kube-system -o 'jsonpath={.metadata.uid}')
  test -n "$source_cluster"
  source_namespace_uid=$(kubectl --kubeconfig "$SOURCE_KUBECONFIG" --context "$SOURCE_CONTEXT" \
    get namespace "$source_namespace" -o 'jsonpath={.metadata.uid}')
  test -n "$source_namespace_uid"
  partial=$(mktemp "$PRIVATE_DIR/pilot-backup.XXXXXX")
  trap 'rm -f -- "$partial"' EXIT
  kubectl --kubeconfig "$SOURCE_KUBECONFIG" --context "$SOURCE_CONTEXT" -n "$source_namespace" \
    exec deployment/backup-catalogue -- tar -C /backups/sets -cf - \
      "$BACKUP_ID" current-member-keys current-memory-events.json > "$partial"
  printf '%s %s %s\n' "$source_cluster" "$source_namespace" "$source_namespace_uid" > "$archive.source"
  mv -- "$partial" "$archive"
)
```

For a recovery drill, prepare an empty package with the same approved images,
`models.mode`, silo and sign-in identity settings. The recovery listener stays
on loopback. For an HTTPS sign-in
drill use a private test origin with its own registered callback and the same
issuer and account subjects. Set `PACKAGE_BACKUP_KEY_FILE` to the absolute
name of a private file containing the original backup encryption key during
secret preparation. Set `pilotRestore` to
`{"enabled": true, "backupId": "BACKUP_ID"}` with the real ID. After
`package-up`, set `DEV_STACK_ID` to the recovery slot. The import uses the
connection and namespace recorded for that slot for both the rollout check
and extraction. It refuses the original namespace, even when context names
differ. A drill can reuse a disposable slot after teardown gives the new
namespace a different ID and new volumes. An older export without a namespace
ID still needs a separate slot or cluster.

```sh
(
  set -eu
  archive="$PRIVATE_DIR/pilot-backup-$BACKUP_ID.tar"
  read -r source_cluster source_namespace source_namespace_uid < "$archive.source"
  set -- "$archive" "$source_cluster" "$source_namespace"
  if [ -n "$source_namespace_uid" ]; then
    set -- "$@" "$source_namespace_uid"
  fi
  node --experimental-strip-types infra/package/pilot-archive-import.ts "$@"
)
```

Follow [Restore one pilot backup](#restore-one-pilot-backup) to stop the
catalogue and run the restore Job. Confirm the saved chat, survey answers,
persona and surviving memory facts are readable. Facts forgotten since the backup
remain absent. The server refuses writes with `restore_read_only`.
Never point the live pilot route at a
drill install. Clear the drill through the guarded package cleanup after
retaining its evidence.

## Update the running pilot

The latest fresh-installation journey passed the fresh dev-stack startup and browser checks,
then updated a populated installation and checked manual and automatic rollback.
Sign-in, saved chats, byte-identical PDF downloads and new replies passed at
1280 px and 390 px before teardown. A fleet-marked shell and an update with a
corrupted backup were refused before Helm changed anything. The
[journey receipt](../../docs/process/work-pilot-1167-s3/journey.md) records the
passing run for #1167 slice 3, merged in PR #1229.

The run used the stand-in model. It does not prove an update with a real provider
or a production pilot cutover. The pilot remains tailnet-only on one development
host, with the documented host-risk exception. The update command supports the
same chart version only; it does not qualify a move to another host.

`package-upgrade` updates a populated pilot on the same chart version. It keeps
its volumes, sign-in settings, provider credentials and saved route. The operator
uses the worktree and slot that installed it. Both update and rollback refuse
fleet tasks whenever `OPENCRANE_FLEET_TASK` is set, including an empty value.
An operator without that marker can use either owned secondary slot.
A maintenance window keeps people
out of chat until the command finishes. Computer homes are retained but are not
part of the backup.

Before changing the release, the command runs a new backup with the installed
version. It checks the catalogue, copies the complete set into the slot's private
update directory and checks the copied bytes again. An old installation whose
backup cannot verify is refused. It needs a separate recovery plan or a fresh
install; this command does not bypass the backup check.

Fresh preparation and in-place updates use `modelRuntimeSettings` from
`model-settings.ts` for generated runtime defaults, including `MEMORY_MCP_UPSTREAM`.
Preparation writes them into the runtime Secret. Updates pass the complete result
through `runtimeSettings` into every server, model, worker and backup container that
reads that Secret. These values override old defaults and keep the completed bootstrap Job.
Helm pins the three public certificates in `keyCheckFingerprint` for upgrade and rollback.

Update the chart and the Server and models images together. A previous
release may have saved `MODEL_DECISION_URL=http://server:43001` in the shared
runtime Secret and Helm values. On upgrade the chart drops that value and
sets an empty `MODEL_DECISION_URL` for each running container that reads the
Secret. This overrides the inherited address without editing the Secret
needed for rollback. The completed bootstrap Job stays unchanged.
Only an operator upgrade stages renewal. The first 24 hex digits of the old fingerprint
form `keyCheckRevision`. Both new Secret names carry that suffix. Keep every previous pair.
Missing roles, changed fingerprints and less than an hour of rollback time block upgrades.

Both CI image approvals must cover the exact checkout and still have their
artifacts. Tracked changes and any untracked chart file refuse the update. The
computer builder uses that clean commit, checks its image identity and runtime
licences, and checks that its non-root user can read the source. Its checked
archive is published by digest. The build has a 30-minute limit. Cancellation
stops its child process group, then forces it to stop after a five-second grace
period if needed. The installed release's saved scanner approval must remain valid for another
hour so there is time to return to it. An expired or nearly expired approval refuses
before image publication, host preflight writes, scanner Secret creation and backup.
The message explains that scanner-only refresh does not renew this saved approval.
It asks an operator to plan recovery from a verified backup into a fresh installation
before updating. Refreshing the scanner alone cannot make a retry succeed.
The command checks hashes, dates and release bindings for both scanners. It repeats
these checks after the computer build and before Helm changes.
This refusal keeps the scanner's normal expiry checks in place. Having been approved
when installed does not make an old virus list safe for new uploads.
Rollback still refuses an expired scanner. If an update outlasts the reserved hour
and rollback cannot complete, the saved backup and maintenance lock remain for
operator recovery.

For an older pilot, the operator first updates it from its owning checkout with
the merged server and chart. This installs the approval-file mount, split scanner
Secret sources and a fresh scanner. The operator then checks the package and
installs the refresh timer. Scanner-only refresh cannot migrate the older layout.
A saved approval that has expired cannot support rollback, even after the running
scanner has been refreshed. The operator needs a recovery plan from a verified backup
into a fresh installation. This command does not renew a saved Helm revision or bypass
its approval checks. A verified backup is still required before Helm changes.

Save the live slot separately from `DEV_STACK_ID` before any recovery drill:

```sh
(
  set -eu
  PILOT_SLOT="${DEV_STACK_ID:?Set the installed pilot slot}"
  OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366 \
    infra/dev-stack/run.sh package-upgrade --id "$PILOT_SLOT"
  infra/dev-stack/run.sh package-check --id "$PILOT_SLOT"
  infra/dev-stack/install-scanner-refresh-timer.sh --id "$PILOT_SLOT"
)
```

The host-risk switch above is the documented exception for this local box only.
Production hosts must pass without it. No command here changes Tailscale Serve.

The private `pilot-update.json` records the live namespace and release Secret
IDs, the previous Helm revision and images, volume IDs, computer IDs and modes,
source commit and backup ID. Its `pilot-update-<id>/backup` directory holds the
verified copy outside the running namespace. Keep that directory off the box as
well to protect against losing the machine. Raw build logs and image checks stay
in the slot's private `qualification-images` directory.

The command checks scheduled and manual backup Jobs. It then holds the backup
volume's exclusive lock so a new manual or scheduled backup cannot overlap Helm.
A Job that starts while this update holds the lock cannot capture data and does
not block recovery. A real capture or another operation's lock still refuses it.
The first Helm update keeps the server and workers stopped. The command then adds
computers created during the image build and records which are running. A computer
that became idle during the build can stay asleep. Computers stop, then receive
the new image, volumes and mounts from the installed SandboxTemplate.
Each computer keeps its own home volume and mount. Its `volumeClaimTemplates`
are never patched. Suspended computers receive the new template too.
The second Helm update starts services. Both updates reapply the private computer gateway address, because Helm
otherwise resets it to the chart placeholder. The command checks deployment
readiness, server and model health, actual running computer digests and the IDs
of every recorded volume. New computer homes created after restart are retained
and do not change the recorded installation.

If applying an image or checking readiness fails, the command automatically
returns to the recorded revision and each computer's earlier image. It also restores
the volumes and mounts from that release's SandboxTemplate, keeping the home.
It waits for the recorded running Sandboxes and their replacement Pods to become Ready. A computer that stays suspended or
cannot become Ready fails the update like any other failed health check. The restarted
computer worker uses the saved events to decide which computers should run or sleep.
It reapplies the gateway and checks health and the recorded identities again.
An unconfirmed return keeps the backup lock and reports failure. Preserve the
volumes and private logs before investigating. The same recorded rollback can
resume after an interrupted command. It checks the installation and reuses only
its own retained lock and separate lock Pod. It never clears another operation's lock.

A later sign-in, chat or file check can request the same recorded rollback:

```sh
infra/dev-stack/run.sh package-rollback --id "$PILOT_SLOT" --revision "$PREVIOUS_REVISION"
```

`PREVIOUS_REVISION` is the `revision` in that pilot's private `pilot-update.json`.
Rollback refuses another namespace, another release Secret, missing or replaced
recorded volumes,
a recovery installation, an unrecorded revision, an active backup or an expired
scanner approval. Reusing a revision number from a recovery slot is insufficient.
After either command, sign in as an existing member, open the saved chat and file,
and send a new message. Check the next scheduled backup before ending maintenance.
The separate [demo route rollback](#roll-back-the-pilot-route) can take the pilot
out of service while its data is kept for recovery.

## Private owner email

Only the default private development mode reads the development owner email from the [private host file](../dev-stack/README.robot.md#private-owner-email)
shared by development stacks. Preparation reads it before creating credentials,
then copies its value into the private runtime Secret as `DEV_OWNER_EMAIL`.
The packaged bootstrap receives that environment setting. The twice-fresh check
compares the member and both events against the private file's address.

## Optional PostgreSQL primary and standby

P5-3 adds rendering and installer refusal checks. Live installation is not yet tested.
The default remains the existing one-instance PostgreSQL StatefulSet. `postgres.mode: cnpg` replaces that StatefulSet
with one `postgresql.cnpg.io/v1` Cluster named `postgres`, with two instances.
CNPG creates a separate ReadWriteOnce 1Gi data claim for each instance. Required
anti-affinity on `kubernetes.io/hostname` keeps them on different Kubernetes nodes;
a one-node cluster leaves the second instance pending. Each instance requests
50m CPU/64Mi memory and is limited to 500m CPU/384Mi memory. These settings are
fixed in the template; storage and placement overrides are refused.

The supported API contract is CNPG 1.30, listed in the upstream
[support table](https://cloudnative-pg.io/docs/1.30/supported_releases/). Older
contracts, including the retired 1.28 release, are refused. Values must include this reference-only block:

```yaml
postgres:
  mode: cnpg
  operatorContract: "1.30"
  superuserSecret: cnpg-superuser
  applicationSecret: cnpg-projection
```

The two names must differ from each other and from `secrets.postgres`. Both refer
to existing `kubernetes.io/basic-auth` Secrets containing `username` and `password`.
The usernames must be `postgres` and `projection`, respectively. No credential values
belong in Helm. Current preparation supplies `POSTGRES_*` fields, which are not
CNPG credentials. Missing references refuse; this change does not convert those
fields. The installer checks live Secret contents before calling Helm.
Preparation remains unchanged.

`images.postgres` must pass the existing exact-digest review. In addition, the
trusted review file needs `cnpg.operatorContract: "1.30"` and `cnpg.image` equal to
that exact image. This records compatibility with CNPG's [image requirements](https://cloudnative-pg.io/docs/1.30/container_images/),
including a PostgreSQL version tag alongside the digest.
The shipped review has no CNPG approval, so preflight refuses CNPG with today's
images. Test reviews use made-up images only. A direct Helm render checks the
contract, references, immutable pins and private exposure; it does not perform
image review. Preflight remains required before installation. Operator installation,
its version/digest and licence review, and PostgreSQL image promotion remain later work.

The private `postgres` Service keeps the current hostname and selects only
`cnpg.io/cluster: postgres` plus `cnpg.io/instanceRole: primary`. Standby Pods have
`replica` as their instance role and cannot match this selector. CNPG's own default
Services are also ClusterIP. Render checks do not prove live routing or promotion.

CNPG initdb prepares `projections` for owner `projection`. Existing bootstrap still
creates the `server`, `dispatcher` and `openfga` roles and remaining databases.
The current database names map to the design's logical names as follows:

| Existing name | Logical name | Purpose |
| --- | --- | --- |
| `projections` | `opencrane` | Content projections and checkpoints |
| `handlers` | `jobs` | Dispatcher delivery state |
| `openfga` | `openfga` | Access projections |

No database is renamed. `infra/dev-stack/cnpg.ts` checks the advertised
`postgresql.cnpg.io/v1` Cluster API and requires exactly one operator Deployment
selected by `app.kubernetes.io/name=cloudnative-pg`. Its `manager` container must
use `ghcr.io/cloudnative-pg/cloudnative-pg:1.30.<patch>`, optionally with a digest.
This checks the declared version; it does not approve the operator image or prove
that its running binary is healthy. Digest/licence promotion remains later work.

Before Helm runs, the installer reads both basic-auth Secrets in the owned namespace.
It compares their passwords with bootstrap and runtime connections in memory,
including the existing server, dispatcher and OpenFGA roles and database names.
All four generated role passwords must contain exactly 64 lower-case hexadecimal
characters, as bootstrap requires. The installer also checks the connections after
bootstrap imports its own Secret over the runtime Secret. Conflicting connection
fields refuse before Helm, even when the runtime connections are valid.
It refuses connection query parameters that override checked fields. Errors discard
private values and dependency output. Rendered `imageName` fields must match the
exact reviewed PostgreSQL image; container `image` fields retain their existing check.
The shipped review still refuses CNPG. Preparation and bootstrap remain unchanged.

`cnpg-install.test.mjs` runs the installer with synthetic Kubernetes replies and a
synthetic review, then inspects real Helm resources. Incomplete inputs never reach
Helm; image refusals allow rendering but never installation. Complete CNPG and
standalone fixtures reach the release check. These fixtures do not qualify live CNPG.
The [installer receipt](../../docs/process/p5-3-pr2/receipt.md) records local checks.

The installer and route-preparation tests share `expired-certificate-fixture.mjs`.
It signs a peer certificate with an ordered start and end date in the past.
This avoids negative certificate lifetimes, which some OpenSSL versions refuse.
The fixture checks both dates before the expired identity reaches validation.

The fresh-install runner and NATS route preparation tests use `packaged-fixture.ts`
to copy the installer and its local imports into temporary worktrees. The helper
checks imports with the installed TypeScript parser. A new local import must join
the shared file list before either fixture can run. A negative fixture adds an
unlisted local import and checks that copying refuses with the missing filename. These checks do not change
installation behaviour or replace the existing ownership and certificate assertions.

[Bootstrap](https://cloudnative-pg.io/docs/1.30/bootstrap/),
[storage](https://cloudnative-pg.io/docs/1.30/storage/),
[scheduling](https://cloudnative-pg.io/docs/1.30/scheduling/) and
[labels](https://cloudnative-pg.io/docs/1.30/labels_annotations/) describe the CNPG contracts.
The [receipt](../../docs/process/p5-3-pr1/receipt.md) records checks and limits.
Backup/WAL, all-database restore, storage denial, live standby and promotion remain
NOT RUN under #15. Rendering is not live k3d proof.

## Local database backup preview

P5-3 PR 3a adds render/refusal support after PR #738 merged at
`ced4d8002413382f369d99901eb55a4c9e480909`. It uses CNPG 1.30's existing native
[`barmanObjectStore` contract](https://github.com/cloudnative-pg/cloudnative-pg/blob/release-1.30/docs/src/appendixes/backup_barmanobjectstore.md).
Upstream deprecated native support in 1.26. Its 1.30 documentation now identifies
1.31 as the last minor release with native support and removal from 1.32 onwards.
A future upgrade needs a separately tested migration. This preview adds no plugin,
operator, image or registry change. Image/helper compatibility and shipped inventory
belong to p5-4-images1.

The ordinary PostgreSQL and CNPG renders stay unchanged when `postgres.backup` is
absent. For a preview, add this block under the existing CNPG settings, replacing
`cluster-test` with the Helm release namespace:

```yaml
postgres:
  mode: cnpg
  operatorContract: "1.30"
  superuserSecret: cnpg-superuser
  applicationSecret: cnpg-projection
  backup:
    enabled: true
    renderOnly: true
    method: barmanObjectStore
    destinationPath: s3://database-backups/local-check
    endpointURL: https://backup-store.cluster-test.svc:9000
    endpointCA: { name: backup-trust, key: ca.crt }
    s3Credentials:
      accessKeyId: { name: backup-identity, key: ACCESS_KEY_ID }
      secretAccessKey: { name: backup-identity, key: ACCESS_SECRET_KEY }
      sessionToken: { name: backup-identity, key: SESSION_TOKEN }
```

The endpoint must name an HTTPS Service in that namespace, ending in `.svc` or
`.svc.cluster.local`, with an optional port from 1 to 65535 and trailing slash.
URL credentials, query strings, fragments and other paths refuse. The S3 bucket
name has 3–63 lower-case letters, digits or hyphens, starting and ending with a
letter or digit. Optional path segments use letters, digits, underscores or hyphens.
The CA certificate and all three credential parts refer to existing Secret names and keys.
No Secret or credential value is rendered. Rendering checks their shape only;
it cannot establish trust, read the references or verify the endpoint's owner.

The Cluster requests AES256 object-store encryption for both `data` (base backup)
and `wal` (write-ahead log). One `ScheduledBackup` names that Cluster, explicitly
uses `barmanObjectStore`, and fixes `schedule: "0 0 0 * * *"`, `suspend: true` and
`immediate: false`. The [upstream scheduling contract](https://github.com/cloudnative-pg/cloudnative-pg/blob/release-1.30/docs/src/backup.md#scheduled-backups)
uses six fields including seconds. The suspended schedule requests no scheduled
or immediate base backup; no on-demand `Backup` is emitted. Overrides, inline
credentials, other methods and standalone backup settings refuse.

Suspension does not stop WAL archiving if someone applies the Cluster directly.
The package installer therefore refuses any `postgres.backup` setting before Helm,
even with ordinary CNPG image approval. Removing this refusal needs compatible
images and backup helpers, live credential/CA/endpoint checks and storage proof.
The preview must not be installed directly. AES256 settings request server-side
encryption; rendered YAML does not prove encryption or constitute a database backup.

Real Helm and installer tests cover the preview and refusals. The installer uses
synthetic Kubernetes replies and image approval. All three database recovery,
missing WAL, denied storage access, encryption, standby promotion and fresh-install
backup work remain **NOT RUN**. Local S3 would prove local recovery only. The
matched event/database/object/volume set in the accepted design remains later work.

### Ownership timeout tests

`chart.test.mjs` checks cancellation and deadline expiry while a real child process
stands in for a stalled namespace or node query. Docker and Kubernetes replies are
test fixtures. The tests do not contact an installed stack.

The backup checker, ownership checks and real `commandTimeout` function share a
controlled clock. The fixture records the time read when a timeout is calculated.
It then adds a 10 ms scheduling pause before the first child starts, followed by
50 ms for its ownership reply. Real timers still stop the stalled child.
Each child timeout must be positive and no greater than the time remaining at its
calculation. Timeouts must never increase. The first timeout must be 500 ms and
the last must be 440 ms. These comparisons have no tolerance.

Comparing against the later child start time previously allowed only 2 ms for
scheduling. That comparison rejected a valid timeout whenever the delay exceeded
2 ms. The controlled pause reproduces that failure without depending on how busy
the runner happens to be.

## Exact database recovery preview

P5-3 PR 3b builds on PR 3a, merged as PR #749 at
`441c96a4f6f87bcc9410335c332972895c9a5d83`. The accepted design is backup steps
3–4 and D03/D06/D07 in `docs/specs/phase-5/`. This preview follows the CNPG 1.30
[recovery contract](https://github.com/cloudnative-pg/cloudnative-pg/blob/release-1.30/docs/src/recovery.md)
and the native object-store contract linked above. Native support is deprecated;
this change adds no plugin.

For a recovery preview, use `postgres.recovery` instead of `postgres.backup`.
Keep the existing CNPG mode, operator contract and role Secret references.
This example names a recorded source and an exact WAL position:

```yaml
recovery:
  enabled: true
  renderOnly: true
  method: barmanObjectStore
  source: recorded-origin
  serverName: postgres
  destinationPath: s3://database-backups/local-check
  endpointURL: https://backup-store.cluster-test.svc:9000
  endpointCA: { name: backup-trust, key: ca.crt }
  s3Credentials:
    accessKeyId: { name: backup-identity, key: ACCESS_KEY_ID }
    secretAccessKey: { name: backup-identity, key: ACCESS_SECRET_KEY }
    sessionToken: { name: backup-identity, key: SESSION_TOKEN }
  recoveryTarget:
    backupID: "20261026T120000"
    targetLSN: "0/7000028"
    targetTLI: "2"
```

`source` binds `bootstrap.recovery.source` to exactly one `externalClusters` entry.
`serverName` selects the source server's folder within the saved S3 path; it is
never inferred from the new Cluster name. Both names use 1–63 lower-case letters,
digits or hyphens, starting and ending with a letter or digit. Storage addresses,
CA and credential references use the same validation as the backup preview.
The references must exist in the fresh target namespace. YAML checks their shape,
not their contents, ownership, permissions or availability.

The target requires a Barman timestamp ID (`YYYYMMDDTHHMMSS`), a hexadecimal LSN
with 1–8 digits on each side of `/`, and a quoted decimal timeline from 1 to
4294967295. There is no `latest` fallback. Other targets and overrides refuse.
Recovery replaces `initdb` and keeps the actual `projections` database, `projection`
owner, application Secret and superuser Secret. These package names differ from
the older `opencrane`/`jobs` labels in the accepted design; no database is renamed.
No backup writer or schedule is emitted. Any simultaneous `postgres.backup`
setting refuses, even when disabled, so recovery cannot write into its source.

The description is for a fresh Cluster with new storage in an isolated namespace,
not an existing installation. Rendering cannot prove that a destination is empty.
The package preflight refuses every recovery setting before Helm, even with
synthetic ordinary CNPG image approval. The preview must not be applied directly.
Opening installation needs reviewed images/helpers, checks of the fresh target
and private storage references, and real recovery proof with effects kept stopped.
No image or inventory files change here.

Real Helm tests check exact values, unchanged ordinary resources and refusals.
Installer tests use synthetic Kubernetes replies. Live restore, WAL availability,
missing/corrupt backups and denied storage access remain **NOT RUN**. Rendered YAML
does not prove storage access or a usable restore. A database-only restore would
still not qualify the matched event/database/object/volume recovery set.

## Three-peer NATS rendering

The chart describes three peers for preview or checked installation. Installation
requires `renderOnly: false`. Preflight accepts only the four settings below and
requires `reviewed-images.json` to contain `natsCluster.replicas: 3`, plus
`natsCluster.server` and `natsCluster.web` equal to the exact reviewed image pins.
The shipped review has no such approval, so its old image still refuses.
Preparation can pass preflight before route objects exist. Image promotion is separate.

| Setting | Default | Required for the cluster |
| --- | --- | --- |
| `natsCluster.enabled` | `false` | `true` |
| `natsCluster.renderOnly` | `false` | `true` for preview; `false` for installation |
| `natsCluster.routeCASecret` | empty | Separate Secret containing only public route trust in `ca.crt` |
| `natsCluster.peerCertificateSecrets` | empty list | Three distinct Secrets, ordered 0–2, each with `tls.crt` and `tls.key` |

The chart renders three one-replica StatefulSets, `nats-0` through `nats-2`.
Their Pods are `nats-0-0` through `nats-2-0`; each gets its own `data` PVC.
Required anti-affinity places peers on different Kubernetes nodes. Fewer than
three eligible nodes leaves Pods pending. The disruption budget keeps at least
two ready Pods during voluntary eviction. A TCP readiness probe checks the client
listener only; it does not prove an R3 stream or a working quorum.

The private headless Service `nats-routes` publishes addresses before readiness
so peers can discover each other during startup. Peer `i` advertises
`nats-i-0.nats-routes.<namespace>.svc.cluster.local:6222` and lists the other two
addresses explicitly. This render assumes Kubernetes' `cluster.local` DNS domain.
Each certificate must cover that peer's full DNS name and have both `serverAuth`
and `clientAuth` usages. Only that peer mounts its certificate Secret.
Route trust must contain a separate route-only issuer, never the client CA.
The chart rejects reused Secret names, but offline rendering cannot inspect
certificate contents or prove which issuer signed them. The separate preparation
command below checks issuer custody and certificate contents.

The ConfigMap uses a chart copy of `infra/nats/cluster.conf`; the render test
requires byte-for-byte equality. It includes the existing `nats.conf` from
`secrets.nats`, preserving client TLS and account permissions. Client files and
public NKey settings still come from that Secret. Route trust, identity, addresses
and storage are set explicitly per peer. Required Secret keys have no optional
fallback. No signing key belongs in the route trust Secret.

`chart-render.test.mjs` checks the real Helm output and uses the pinned NATS server
to parse each peer's configuration with disposable certificates. It checks missing
trust refusals, storage, node separation rules, private services, the disruption
budget and unchanged default rendering. `preflight.test.mjs` checks image compatibility
and refusal of the shipped image. Existing event-store cluster tests retain real TLS refusals.
[The receipt](../../docs/process/p5-4-pr2/receipt.md) separates source checks from
three-node placement, R3 bootstrap, rotation and P5-5, all still NOT RUN.

## Private NATS route preparation

P5-4 PR 3b adds `prepare-nats-routes.ts`. After ordinary private preparation, run
`DEV_STACK_ID="$DEV_STACK_ID" node --experimental-strip-types infra/package/prepare-nats-routes.ts /private/cluster-values.json`.
The values include the cluster render settings above. The command checks the recorded
package owner, uses its verified Kubernetes context, checks reviewed image pins and
renders the real chart in that namespace. Each Secret read and creation checks the
package owner and namespace UID again. The private kubeconfig travels in the child environment.
Without a separate target, it uses the existing `k3d-ocn` context. There is no caller
context override. Offline chart rendering does not connect to Kubernetes.

A separate 30-day route issuer signs three distinct keys and certificates. Each
certificate has exactly its peer's private DNS name and both TLS usages. The command
checks dates, signatures, key pairs and separation from the existing client issuer.
Only public `ca.crt` reaches the trust Secret; each peer Secret contains only its own
`tls.crt` and `tls.key`. All four Secrets are immutable and created without replacement.
The signing key stays under the claimed directory in `nats-routes`, with directory
mode 0700 and file mode 0600. No issuer key is mounted into a peer.

A successful retry verifies the saved namespace, references, object UIDs and exact
contents. Changed or foreign objects, missing objects and incomplete preparation
refuse without overwriting anything. An interrupted attempt requires operator inspection;
there is no automatic cleanup, renewal or recovery. Command output is withheld on failure.
Installation reuses this validation without generating or creating objects. It
requires the exact saved namespace, context, worktree, references, object UIDs and
contents, immutable objects, distinct peer keys, exact DNS names, valid dates, both
TLS usages and separate route trust. The live NATS client CA must still match the
prepared client CA. Every object operation rechecks ownership.
The target must be recorded and isolated, with exactly three recorded node UIDs,
three different hostnames and three Ready, schedulable nodes without blocking taints.
`cnpg-install.test.mjs` uses synthetic Kubernetes replies and real Helm to check
admission and refusal. Live R3 remains NOT RUN; see the
[installer receipt](../../docs/process/p5-4-pr5b/receipt.md).

`nice -n 10 node --experimental-strip-types --test infra/package/prepare-nats-routes.test.mjs`
runs disposable certificate and Kubernetes command fixtures, including pinned NATS parsing.
The [receipt](../../docs/process/p5-4-pr3/receipt.md) records source checks.
Live rotation and three-node installation remain NOT RUN.

## Packaged bootstrap

`chart.test.mjs` checks that backup cancellation stops a real child process.
Its controlled clock checks that ownership checks reduce the time available
for later commands. Run without a dev stack:

```sh
nice -n 10 node --experimental-strip-types --test infra/package/chart.test.mjs
```

P5-4 PR 5a carries one replica choice through preparation and bootstrap. The private
settings writer chooses `1` when `natsCluster` is absent or explicitly disabled.
It chooses `3` when `enabled` is `true` and `renderOnly` is a boolean. Missing or
invalid flags and conflicting modes refuse before credentials or Secrets are written.
It writes the same value to `NATS_REPLICAS` and `COMMAND_NATS_REPLICAS`.
The preparation entry point runs image and settings preflight first. It does not
require route objects, which the separate route preparation command creates later.

Before any Helm command, the installer requires both runtime replica settings to
match the chart's count. Any same-named setting in the bootstrap Secret must also
match; bootstrap cannot supply a missing runtime setting. It compares the Secret
fields in memory and reports only a fixed error, never their supplied values.
`cnpg-install.test.mjs` records executed commands and checks that mismatches,
missing fields and conflicting overrides run no Helm command. Matching R1 inputs
reach rendering and the existing-release check. Prepared R3 with a synthetic image
review reaches exactly one install; the shipped review still refuses.

Bootstrap requires both replica settings to be exactly `1` or `3` and to agree.
It checks them before database setup, stream provisioning and private owner files.
It passes that count to the existing `EVENTS` stream and writes it into the owner's
private `command.env`. The dispatcher consumer inherits the stream's count.
An existing incompatible stream refuses without changing its configuration or data.
There is no extra stream or automatic conversion from R1 to R3.

Before provisioning, bootstrap polls the authenticated `bootstrap.meta` service.
For R3, the JetStream metadata leader must report at least three distinct current,
online metadata peers, including itself. Replies from followers cannot grant readiness.
For R1, the leader alone suffices; a standalone server has no metadata group.
A metadata group stores the shared stream and consumer settings, separately from events.
Each request waits at most one second. Failed readiness checks run again after at
most 200 ms, within one 120-second deadline. Expiry names the replica count and
limit, closes the connection and leaves the stream and consumer untouched.
Only unavailable readiness reads are retried. Incompatible-stream refusals fail
immediately. The bootstrap failure stage names the replica count and time limit.
The NATS settings expose this one read service only to the command key; no HTTP
monitoring port or system-account credentials are added.

The leader's report does not show whether it has received each peer's storage
statistics. For R3 only, bootstrap retries the explicit peer-offline placement
refusal: `JetStreamApiError`, status 400, code 10005 and description
`no suitable peers for placement, peer offline`. The fixed backoff is 200 ms,
shortened only to stop at the deadline. Metadata readiness and placement share the
same 120-second deadline; placement gets no new time allowance. Expiry reports a
fixed placement error and closes the connection without adding a consumer.
Every later setup request on bootstrap's dedicated connection also uses only the
remaining time, capped by the SDK's own request timeout. This covers both API
checks, stream lookup or creation, and dispatcher consumer creation. Bootstrap
checks the deadline after each reply and each setup step. A late successful reply
refuses before the SDK can start another request; a late placement refusal gets
no extra wait or retry. The connection closes on refusal. A request already sent
may have reached NATS, so refusal does not undo a stream or consumer that
NATS has already created.
Every other creation error, including timeouts, lost replies and other JetStream
codes or refusal descriptions, fails immediately. R1 creation is never retried.
The [readiness evidence](../../docs/process/ci-flakes-15.md) records the checks.

The Helm preview includes the same Job, service account and private mounts as the
default render. The shipped image pin is unchanged and has not been qualified for
this source. Image promotion and live controller, storage and placement checks
remain separate work.

The chart tests inspect real Helm output and the existing preparation fixture's
written settings. `bootstrap.test.ts` executes the bootstrap functions with disposable
TLS NATS peers and captures the private settings passed to the owner command.
It checks standalone and clustered R1, R3, consumer inheritance, invalid settings,
an unchanged incompatible stream, delayed metadata readiness, placement recovery,
shared-deadline refusal and immediate refusal of other creation errors.
Late-reply tests make metadata ready at 119,800 ms and receive a setup reply at
120,800 ms. They check refusal at each request, no later setup requests and no
consumer after late stream creation. Another test checks that all five SDK
requests receive the decreasing time left. A late placement refusal checks that
bootstrap neither waits again nor creates a stream or consumer.
Every clustered bootstrap test prepares real NATS placement statistics and removes
the empty R3 setup stream before replacing replies or clocks. It still requires
zero streams before provisioning. It polls the real account count for at most
20 seconds after deletion and reports the last count on expiry. This allows the
account report to catch up without adding a fixed wait.
The ordinary R3 test uses real time.
These are source checks. Images, controller and storage prerequisites, and
live Kubernetes placement are NOT RUN. The
[receipt](../../docs/process/p5-4-pr5a/receipt.md) records the checks.

## Event-byte export

`event-backup-run.ts SILO ATTEMPT DESTINATION` uses the existing `NATS_*`
connection settings and TLS/NKey files. It is a local operator command, with no
application endpoint. The existing administrative command identity can snapshot;
projection, dispatcher, computer and gateway identities cannot. No account grants
change. Operators supply the source silo id and a fresh attempt id. Every retained
event must name that silo. Empty logs are refused because they cannot prove this binding.

The destination must be absent, below a real, owned mode-0700 directory with no
symlink ancestors. New directories use 0700; temporary and final files use 0600.
A successful capture publishes `events.snapshot`, then `descriptor.json` last.
Handled failures remove the owned destination. A killed process can leave partial
files; a directory without its descriptor is unusable and is never overwritten.
No archive is encrypted by this command. Both files remain private operator material.

The strict descriptor records `kind=event-bytes-only`, silo, attempt, stream name,
creation time, configuration, retained range, per-subject last global positions,
event count, identity digest, archive byte count and SHA-256. NATS-generated metadata
is omitted because INFO and SNAPSHOT annotate it differently. Free-form descriptions,
customer metadata and unsupported configuration values refuse. The identity digest
hashes UTF-8 JSON arrays `[globalSequence, natsSubject, eventId]`, each followed by a
newline, in global order. Event bodies never enter the descriptor or command output.

Limits are 64 MiB each for scanned event bytes and snapshot bytes, 100,000 events,
1 MiB per management reply, two seconds per request and 60 seconds overall.
Tests can tighten the byte/time bounds. Connection setup shares the command's
60-second deadline; a 65-second process limit also bounds shutdown. SIGINT/SIGTERM
cancel capture. Snapshot messages with failure status headers refuse, including
empty final messages with status 500 (block read failure) or 408 (acknowledgement
timeout). These failures remove partial output and publish no descriptor. Errors
never include the server's status description.
Lost connections, missing final chunks, malformed replies, holes,
changed creation time, configuration or retained positions refuse. The command
saves no consumer state and never changes admission or resumes work.

P5-7 PR 1 covers event-byte proof only. Stable positions are not proof of quiescing.
CNPG/WAL, objects, volumes, custody inventory and coordinated restore remain later
work, with live P5-3/P5-5 still required. See the
[receipt](../../docs/process/p5-7-pr1/receipt.md).

## Event-referenced object copy

`collectObjectBackup` in `object-backup.ts` accepts source and empty disposable NATS
connections, the existing scoped `storageClient`, and options naming the private
event archive directory, a new destination, silo, attempt and `backupKeyFile`. `writersStopped: true`
and `disposable: true` are required. The operator must stop writers and keep them
stopped throughout. Unchanged positions alone cannot prove this.

The helper restores the checked archive into that disposable server before reading
its `file.uploaded` events. It reuses event descriptor, subject, silo and source
position checks. Both NATS servers must be standalone, with the source reachable.
The target stays isolated and is left intact on success or failure; dispose of it
separately. No product process starts. This helper has no command-line wrapper.

Only the fixed `files` bucket is read. Addresses must match the event's silo,
conversation id, file id and hash. Delivered files and screenshots stay included;
unreferenced objects are outside scope. Matching duplicates share one copy;
conflicting counts or hashes refuse. Capture is limited to 1,000 distinct objects,
64 MiB of object bytes and 60 seconds including archive validation and restore.
Tests may tighten those limits. Existing event archive limits still apply separately.

Absolute directories must be owned, mode 0700, with no symlink ancestors. The new
destination must not exist. Object files and the descriptor use exclusive mode 0600.
Each object is counted, hashed, encrypted and flushed before `descriptor.json` is published.
The key file contains exactly 32 raw bytes, belongs to the process user and has mode
0600. Missing files, links, other modes and other lengths refuse before capture.
The caller passes its path in process memory through `backupKeyFile`; neither key
nor path belongs in command arguments, logs, events or the descriptor. No wrapper
accepts this path on the command line. Keep the key separate from the copied files.

Node's built-in AES-256-GCM encrypts each file with a fresh random 12-byte nonce.
The associated data is UTF-8 JSON `[identity, sha256]`, using the opaque object
identity and archived content hash. Each file contains that nonce, ciphertext,
then the 16-byte authentication tag. No plaintext object is written. The descriptor
uses version 2 and `encryption: aes-256-gcm`; object byte counts still count plaintext.
`readBackupObject(directory, keyFile, reference)` in `event-restore.ts` reuses the
private-file checks, authenticates the encrypted bytes and checks their plaintext
length and hash before returning any bytes. Changed ciphertext, nonce, tag,
identity, hash or key refuses with `Object restore refused`. It returns checked
bytes to its caller; uploading restored files and reopening an installation remain
outside this helper. The reference must come from the checked archive's inventory.

Capture cancellation reaches the HTTP request before headers, during region lookup
and during object download. Requests also have socket and absolute time limits.
All replies except expected object downloads are limited to 64 KiB before the SDK receives them;
headers are limited to 16 KiB. A failed capture destroys its active request.
The private descriptor binds silo, attempt, event archive and descriptor hashes to
each object's opaque identity, byte count and SHA-256. Names, addresses and bytes
never enter diagnostics or the descriptor. A failed capture removes only its own
output and returns `Object backup refused` without a dependency error or cause.
The archive and source positions are checked again before completion. Each encrypted
file's hash is calculated from the nonce, ciphertext and tag sent to disk. Every saved
file must still match that hash before completion, including after later files copy.
An optional final callback receives each filename and original encrypted hash after
its copy finishes. Combined capture keeps these hashes for its final comparison.

`apps/server/test/recovery/objects/object-backup.test.ts` runs in the existing CI test glob with
real disposable NATS and scoped MinIO. Selected stream faults are injected after
opening a real object response. The [receipt](../../docs/process/p5-7-pr2/receipt.md)
records local checks. P5-7 remains PARTIAL: CNPG/WAL, computer volumes,
coordinated-set completion, admission reopening and fresh-install recovery are NOT RUN.
The private descriptor is trusted operator material, not an authenticated manifest.

## File object restore

`restoreObjectBackup` in `object-restore.ts` accepts the stopped NATS target and
`proof` returned by `restoreEventBackup`, plus source and target `storageClient`
instances. The caller supplies `directory` for objects, `eventDirectory`,
`backupKeyFile`, `silo`, `attempt`, `targetSilo`, and true `stopped`, `exclusive`
and `disposable` confirmations. These confirmations alone never authorise a target.
`provisionDisposableObjectTarget(silo)` creates a fresh local MinIO container with
new private credentials and no product processes or existing data mounts. It uses
the linux/amd64 image manifest listed in the
[CI download notes](../../scripts/ci/README.robot.md#test-image-downloads), so it
does not fetch the index's attached build records from the mirror. It issues
one short-lived lease and writes an owner marker with the silo and a random instance
id into `opencrane-restore/owner`. It returns `client`, `name` and an explicit `close`
operation. The caller retains the target for inspection until it chooses to close it.
Only clients registered by that provisioner in this process can restore files.

Docker starts from the private directory and receives only `environment` as the
environment filename. No private directory or credential value enters its command
arguments. Directory creation and every later setup failure return
`Disposable storage provisioning refused`. Cleanup still attempts container and
directory removal; cleanup failures cannot replace the provisioning refusal.
Explicit `close` failures return `Disposable storage cleanup refused`.
`apps/server/test/recovery/objects/disposable-object-target.test.ts` observes the real Docker launch
arguments and injects directory, file and Docker failures, including simultaneous
setup and cleanup failures. It uses disposable MinIO and removes its containers
and volumes even when the injected cleanup fails.

Restore claims the registered instance once, including after a failed attempt.
It refuses a foreign silo, an unmanaged client, a closed instance or a second claim.
Before bucket creation, before each upload and after readback, it checks the actual
Docker process list contains only MinIO, checks the loopback port matches the client,
and reads the exact owner marker back from that endpoint with a byte limit. Missing,
changed or oversized markers refuse. Endpoint and lease swaps cannot reuse caller
declarations to authorise another silo. No product process receives these credentials.
Docker administrators remain trusted: they can inspect credentials or alter running
containers. This helper does not claim isolation against host administrators.
Endpoint comparison also rejects the source address.
The private descriptors remain trusted operator material, not signed manifests.

Before creating the files bucket, it checks the merged version-2 encrypted descriptor,
both archive hashes, silo and attempt, private paths/modes/owners, every file's
authentication, count and checksum, and the checked events' addresses and MIME types.
Matching upload references share one object; conflicting references refuse.
At most 1,000 objects and 64 MiB of plaintext stay in memory. The whole operation
has 60 seconds; `timeoutMs` may shorten it and `signal` may cancel it.

Only the local MinIO fixture is qualified. Atomic bucket creation must refuse an
existing bucket, even if empty; S3 providers that accept repeated creation are
unsupported. Each upload also requires the address to be absent. Every object is
read back, counted and hashed, with its stored MIME type checked. No failure deletes
or resends anything. All failures return `Object restore refused; keep target isolated`.
A rerun refuses the leftover bucket. Credentials and paths stay out of diagnostics.
Bytes grant no access: replay/access comparison and current custody/deletion checks
still apply. No scan, delivery, event recreation or admission reopening runs here.
The [object-only receipt](../../docs/process/p5-8-pr2/receipt.md) records the checks.

## Computer volume inventory

`collectComputerVolumeInventory` in `computer-volume-inventory.ts` takes reachable
source and empty disposable NATS connections and the private archive directory,
silo and attempt. Its Kubernetes settings are the caller's already checked context,
private kubeconfig path, namespace and namespace UID (from package ownership checks).
It verifies that namespace against Kubernetes twice. It neither claims a namespace
nor changes any Kubernetes resource. The optional read function is for controlled tests.

The existing restore and history readers check and replay the archive. Assistant
creation and computer claim/ready events supply the current generation and exact
Sandbox UID. Missing or conflicting bindings refuse, including older readiness
records without a generation or Sandbox UID. Lost and retired computers still
require their retained home. Repeated claims must advance the generation by one;
a computer cannot change assistant or name. Empty inventory requires no archived claims.

The helper uses `@opencrane/isolation-workloads-kubernetes` to check labels,
home ownership and suspension.
It requires exactly one matching Sandbox and `home-<computerId>` PVC, with one
controller owner reference to that exact Sandbox UID. The PVC must have phase
`Bound` and a `spec.volumeName`. The helper reads that named PersistentVolume
and requires phase `Bound` and a `spec.claimRef` with the exact PVC namespace,
name and UID. Missing volumes, old claim UIDs and foreign claims refuse. The
second observation repeats these checks and compares the PV name, UID and resource
version as well as the PVC and Sandbox records. Kubernetes credentials need read
access to those cluster-wide PersistentVolumes. The kubeconfig path stays in
`KUBECONFIG`, outside command arguments. The suspension report must
say `Suspended=True`, `reason=PodTerminated`, and name the current Kubernetes
resource generation. That generation is separate from the archived computer generation.
All Pods in the namespace are checked, including unrelated Pods mounting the home.
Partial lists, duplicate ownership, denial, timeout and changed resources refuse.

Limits are 1,000 assistants, 10,000 resources per list, 2 MiB per Kubernetes reply
and 60 seconds overall. Kubernetes commands have an eight-second request limit and
a ten-second process limit, with cancellation and bounded output. Existing event
archive limits apply. Source/target history and private archive files are rechecked.
The returned private record contains only silo, attempt, archive/descriptor hashes,
namespace name/UID/version and each assistant/computer generation with Sandbox and
PVC and backing PersistentVolume names/UIDs/versions. It saves no file and emits
no event or public API response.
Every failure returns only `Computer volume inventory refused`, without a cause.

`tests/integration/event-store/recovery/test/computer-volume-inventory.test.ts` uses real disposable NATS
archive/replay and synthetic Kubernetes replies. The target remains isolated and
must be disposed of by the caller. A result describes observations during this call;
it cannot lock out later writers. Keep writers stopped through later byte capture.
P5-7 PR 3a is the first volume part only. Live volume capture, CSI snapshots, custody
backup and live quiescence remain NOT RUN. This is not coordinated-set completion.

## Computer home export

`collectComputerVolumeExport` in `computer-volume-export.ts` uses the inventory's
source, empty disposable target and options, plus `backupKeyFile`, a new absolute
`destination`, and `writersStopped: true`. Keep writers stopped throughout. The
inventory checks suspension and absence of Pods again after copying; the helper
does not stop writers itself. There is no command-line or public API wrapper.

The trusted internal reader receives the checked inventory, cancellation signal and
one requested home, in that argument order. For each home it supplies that exact
identity, one Readable, its expected byte count and SHA-256. Every inventoried home
is required, including lost and retired homes. Zero homes is valid only when the
event-derived inventory is empty. All homes share a 64 MiB plaintext limit and one
60-second deadline, including inventory checks. Reaching the deadline refuses;
exactly 64 MiB is allowed. The helper reads homes sequentially inside one pair of
inventory observations. Missing, substituted or wrong-generation replies refuse.
The reader must honour cancellation before returning a stream. The helper destroys
active streams and any stream returned after cancellation. Tests may shorten the deadline.
Caller-declared metadata is not proof that a live PVC supplied those bytes.
Kubernetes export and mount/Pod ownership proof remain later work.

The inventory's optional fifth argument runs the copy between its two observations.
It receives a copy of the checked identities. Later ownership, resource version,
history or archive changes refuse completion. Stable observations cannot prevent
changes after the final check. Dispose of the isolated NATS target separately.

The key uses the existing private 32-byte key-file checks. Directories must be
owned, mode 0700 and free of symlink ancestors; existing destinations refuse.
Files are named `home-0000.enc`, `home-0001.enc` and so on, in inventory order.
Each is mode 0600: a random 12-byte nonce, AES-256-GCM ciphertext, then the 16-byte
tag. Associated data is UTF-8 JSON
`[2, "volume-export-only", "aes-256-gcm", binding, entry]`. `binding` is the complete
checked inventory, including namespace, Sandbox, PVC/PV, generation, silo, attempt
and both event archive hashes. Each `entry` has `file`, `home`, `byteCount` and
`sha256`, in that order. `home` is the full matching inventory entry. Swapping files
or identities fails authentication. No plaintext file is made and no archive is
extracted. The helper counts and hashes bytes as they arrive.

Each encrypted home has an in-memory hash calculated from the nonce, ciphertext and
tag sent to disk. The saved file must still match that hash after all copies and
inventory checks. The optional sixth argument receives each filename and encrypted
hash after its copy finishes, so combined capture can retain the original output.

After complete input, encryption and flush, the inventory checks run again.
Only then is the private descriptor published and returned with version 2,
`kind: volume-export-only`, `encryption: aes-256-gcm`, `binding` and `exports`.
`volumeExportDescriptorSchema` checks this format before publication. It rejects
unknown fields at every level, unsupported versions or encryption, unsafe file
names, missing or duplicate entries, identity mismatches and aggregate overflow.
Version 1 is no longer accepted. Schema checks alone do not authenticate files;
recovery must also verify each file's GCM tag against its associated data.
Errors contain only `Computer volume export refused`, without a cause. Failure
removes owned output where possible; incomplete output is never a completed export.
Keys, key paths and home contents stay out of descriptors and diagnostics. A valid
32-byte key cannot be identified as the wrong recovery key during encryption;
independent decryption checks that changed keys or authenticated data refuse.

P5-7 PR 3c extends #753's writer and keeps #743's inventory unchanged.
`tests/integration/event-store/recovery/test/computer-volume-export.test.ts` uses real disposable NATS,
synthetic Kubernetes replies and distinct local streams through the production
writer. It checks independent decryption, second-home failures, retained homes,
strict descriptors, changes during either copy and shared size/deadline boundaries.
The [local receipt](../../docs/process/p5-7-pr3c/receipt.md) records these checks.
Live PVC capture, CSI, custody backup and coordinated recovery remain NOT RUN.

## Matching component capture

`collectBackupCapture` in `backup-capture.ts` composes the existing event, object and
home collectors. Supply the source connection, two distinct owned disposable NATS
connections, the existing storage client, export options, a trusted home reader and
a Kubernetes reader (or `undefined` for the existing adapter). The namespace/context
must already be checked. Both targets must be empty; they remain intact and isolated
on success or failure. Lost completion is unknown and never triggers erase or resend.

The absent destination is created under an owned private directory. Its `events`,
`objects` and `homes` children retain the existing formats. One original deadline
(at most 60 seconds) and cancellation cover the sequence, including final checks.
Each stage receives only the remaining time. Keep `writersStopped` true throughout;
the helper checks it between stages and during home copying. It does not stop or
resume admission, and this assertion does not prove live quiescence.

The helper checks silo, attempt, event archive and descriptor hashes across components.
It retains each encrypted archive's hash when that archive is written, before any
later copy can change it. The event snapshot must match the hash recorded during
snapshot writing. After copying, the helper authenticates every file and home against
its descriptor with the existing restore checkers, checks source history again, and
compares every saved archive with its original output. All checks use the time left
from the original deadline. Any mismatch refuses the whole set before returning
counts and hashes labelled `capture-components-only`. No combined manifest
is saved. Failed attempts may leave partial component evidence; it is not a usable
system backup. Errors withhold dependency messages, private paths and content.

`infra/package/backup-capture.test.ts` uses real disposable NATS and MinIO,
synthetic Kubernetes records and two distinct home streams. It checks matching and
empty-home results, refusals, original-deadline expiry, cancellation, lost completion
and zero calls at actual replay, scheduler, model, tool and credential entry points.
It also replaces an already saved first home while the second home is read, and
replaces a saved event or file archive during a later file copy. Each refuses the set;
changes during the final source check remain covered.
P5-7 PR 4a is partial component evidence. P5-3 remains required. CNPG/WAL, custody
capture, live mounted-source proof, admission stop/resume and the final complete
manifest remain later work. Live qualification: NOT RUN.

## Event-byte restore

`event-restore-run.ts SILO DIRECTORY --disposable` restores the event-only export.
`SOURCE_NATS_*` supplies the reachable source connection; `NATS_*` supplies the
separate disposable target, using the same TLS/NKey fields as export. The operator
must isolate that target and keep all product processes stopped. The explicit flag
confirms it is disposable; this command does not prove Kubernetes ownership.
Both servers must be standalone, without advertised cluster or domain settings, and the
archive must describe one replica. Offline-source and clustered restore are later work.

Before mutation, the helper checks private files, the strict export descriptor,
size/SHA-256, source creation time/configuration, range, ordered event ids and subject
positions. The source must still match the capture. It requires the precise NATS
stream-not-found response for target `EVENTS`; an existing stream, even empty,
refuses. NATS also refuses a competing creator at restore start. No path deletes,
purges or overwrites a stream, and no transfer is retried. NATS assigns a new stream
creation time; that identity must remain stable during target proof checks.

The command uses the export's 64 MiB, 100,000-event, 1 MiB reply and 60-second bounds.
Native restore sends 32 KiB frames and one empty completion frame. An uncertain
completion, timeout, partial transfer or failed close returns a fixed error and
leaves the target isolated. A lost completion reply refuses even if all bytes were
saved. Inspect or dispose of that owned target separately; rerunning refuses any
existing `EVENTS`. The command starts no readers, scheduler or dispatcher.

Tests use real disposable TLS NATS processes and inject selected transport faults.
They restart the event-store client, check stale-position refusal and prove command
history prevents a repeated command after native deduplication is lost. Executable
output checks include private canaries and failed connection cleanup.
See the [receipt](../../docs/process/p5-8-pr1/receipt.md). P5-8 remains partial:
all databases/CNPG, object and volume ownership, current custody/deletion state,
rights/cents comparisons, outbound-effect suppression and reopening are NOT RUN.
A partial event archive cannot authorise a full restore; full P5-8 needs live P5-7.

## Combined event and file restore

`restoreRecoveryBackup` in `recovery-restore.ts` takes source and target NATS
connections, source and target storage clients, and the file restore options without
`proof`. It also requires `volumeDirectory`, `effectsDisabled: true` and `memory`,
containing the trusted
current NATS `source`, `sourceDirectory` and prepared `candidateDirectory`. These
private connections and paths stay in memory; there is no new command-line argument.
The archive source and current deletion evidence are separate inputs. The stopped,
exclusive and disposable confirmations must be true, and both silo declarations must match.
Both event sources must stay reachable and stopped. Operators remain responsible for
stopping their writers and effects; this helper never starts or stops product processes.

`provisionRecoveryEventTarget(silo)` starts a fresh standalone local NATS process
with an empty private directory and a random private token. It returns a connection
and an explicit `close()` operation. The temporary mode-0600 configuration is removed
once the server starts. NATS receives only its configuration filename in arguments;
the private directory is its working directory. Tokens and private paths stay out of
arguments and returned errors. Directory creation, configuration writes and startup
failures return `Recovery event target refused`. Cleanup attempts connection close,
child termination and directory removal even if an earlier step fails. Explicit
cleanup failures return `Recovery event target cleanup refused`; cleanup cannot
replace a startup refusal. Only that registered connection, server identity and
running child can be claimed, once.
`apps/server/test/recovery/recovery-event-target.test.ts` inspects the real spawn arguments
and injects setup and cleanup failures, including simultaneous failures.
The file target must come from `provisionDisposableObjectTarget(silo)`. Host
administrators and the operator's private archive directories remain trusted.

Before mutation, the helper reuses object restore validation against the source:
private descriptors, matching silo/attempt/archive hashes, encrypted object checks,
and event-derived addresses and MIME types. It erases the checked plaintext.
It checks that NATS contains no streams and storage contains only its owner-marker
bucket. It verifies the actual storage owner and process list before native restore.
Immediately before native restore, `checkComputerVolumeBackup` checks the version-2
multi-home descriptor, both exact event archive hashes, silo and attempt. It reuses
the inventory's event reader to require every retained computer and generation,
including an explicitly empty export when events contain no computer claims.
Every listed encrypted home must be present, with no extra files. The backup key
comes from the same private `backupKeyFile` used by the object copy.

Private files and directories must have their expected permissions, owner and real
paths, without symlinks. Their identities and modification times must stay unchanged
through validation. Private reads allow 1 MiB for the event descriptor, 2 MiB for
the home descriptor and 64 MiB for the event archive.
Each home is authenticated with the exporter's complete associated data. Decrypted
chunks are counted, hashed and immediately erased; none are extracted or returned.
All homes share the descriptor's 64 MiB allowance and the original recovery bounds.
Cancellation and deadline checks continue between chunks. Source history and input
files are checked again before returning. This checks saved bytes, not mounted ownership.

Native restore then validates the reachable source again. Its exact result goes to
object restore, which repeats validation against the restored events and reads back
all uploaded bytes. Only confirmed completion of both stages calls `checkMemoryRestore`
with the trusted current source and restored target. The existing check requires a
standalone source and target, a matching history prefix, identical current key folders,
permanent deletion markers and usable surviving keys. It checks all deletion, identity
and stability conditions before decrypting any surviving fact. It changes no custody.
No stage deletes, retries, recreates events or starts actors.

The whole sequence shares one cancellation signal and a deadline of at most 60 seconds.
`timeoutMs` can shorten it. Cancellation closes the NATS connection and active storage
requests. Failed or uncertain completion returns only
`Recovery restore refused; keep both targets isolated`. Successful completion returns
only `{ kind: 'events-objects-and-custody-only' }`. Targets stay intact until the operator
explicitly disposes of them; a second attempt with either claimed target refuses.
There is no command-line wrapper or new archive format.

P5-8 PR 3c is PARTIAL. This result never authorises replay, reads or reopening.
Mounted computer-volume restoration, CNPG/WAL and database restore, full comparisons and credential
renewal still block reopening. Coordinated live recovery is NOT RUN. The
[receipt](../../docs/process/p5-8-pr3c/receipt.md) records local fixture checks.
`recovery-custody.test.ts` restores real events and objects from an old archive, then
checks current deletion markers. It refuses stale or missing custody, unavailable
surviving keys, missing next-revision or orphan markers, changed inventories, wrong
identities, non-prefix history and source movement with zero decryption. Wrong-key
authentication has a separate case. Exercised probes forbid database opening, replay,
key changes, schedulers, models, tools, scanning, delivery and credential release.

## Interrupted handler upgrade check

`upgrade-recovery.ts` collects ordered ids, positions and event SHA-256 values,
plus the members checkpoint and a digest of all six tables owned by that projection.
It stores no event bodies or row values in the comparison result. Writers and
reactions must already be stopped. The checker requires matching event order,
unique ids, complete positions from one, rows and checkpoints. The export descriptor
must agree with those event identities and per-subject positions. The existing
restore helper checks archive bytes; the comparison does not authenticate an archive.

`upgrade-recovery.test.ts` uses the existing SIGKILL fixture after a committed
256-event scan chunk. It retains the failed attempt's previous/target manifests,
refuses a different manifest without changing parked jobs, then restores the earlier
export through `restoreRecoveryBackup` into privately provisioned disposable NATS
and object storage. Current events and memory keys are checked separately from the
frozen archive. Coordinated capture includes two distinct non-empty homes. Only after these checks
does the fixture rebuild disposable projections and rights in a separate database.
No dispatcher, reaction worker or scheduler starts during recovery. A tested local
recording endpoint guards reaction callbacks in both processes and receives zero calls.
A lost restore completion remains uncertain; that target gets no projection, retry
or stream deletion. Truncated bytes and mixed attempts refuse before transfer. The source stays reachable
and unchanged, as required by the event restore contract.

Run the `infra/package/upgrade-recovery*.test.ts` files with Vitest and
`PG_TEST_URL` pointing to a throwaway PostgreSQL admin database, under `nice -n 10`.
The root Vitest file list includes them in CI. Safe fixture results go to
`.tools/upgrade-recovery-proof.json` and `.tools/upgrade-recovery-uncertain.json`.
See the [receipt](../../docs/process/p5-9-pr1/receipt.md). Handler manifests describe
subscriptions only; they cannot establish package/schema rollback compatibility.
Coordinated databases/WAL, mounted volumes, pinned-release upgrade and full P5-9
remain NOT RUN. Later fixture increments below cover objects, custody and rights.

### Budget comparison after interruption

`upgrade-recovery-budget.ts` hashes all rows in `model_budgets`, `model_budget_calls`,
`model_budget_effects` and `model_current_effects` in stable order. It compares that
hash and the budget checkpoint with the saved source and checked archive position.
The fixture uses the existing accounting events and `rebuildBudgetProjection`.
Only the source starts a BudgetActor to save three acknowledged reservations,
a 70-cent settlement and an unresolved effect before export. Recovery starts no
BudgetActor, provider, scheduler, dispatcher or reaction worker.

The same archive restores into empty NATS. Two budget rebuilds retain the original
reservation and permit ids, 210 held cents and 70 settled cents. The unresolved
90-cent reservation stays held. Event comparison and an append spy check for new
spend or retries. Lost completion starts no budget replay and leaves all four budget
tables absent. The recording endpoint is exercised before its count is reset.

`upgrade-recovery-budget.test.ts` changes real database rows before collecting them.
It covers changed holds, missing settlement amounts and saved effects, changed current
effect state, lost reservations, duplicate effects, budget totals, changed identities
and ahead checkpoints. No test substitutes an already calculated hash.
The [budget receipt](../../docs/process/p5-9-pr2/receipt.md) records only event-to-budget
projection proof. CNPG/WAL, objects, volumes, rights, compatible packaged rollback,
admission reopening and full coordinated P5-7–9 remain NOT RUN.

### File comparison and authorised reads after interruption

`upgrade-recovery-files.ts` hashes complete file rows in stable order and reads each
stored object to check its actual byte count and SHA-256. The result contains only
counts, hashes and the files checkpoint. Collection allows 1,000 rows, 64 MiB and
60 seconds. Both checkpoints must equal the checked archive position.

The fixture acknowledges a text upload and a PNG screenshot before export. It uses
the merged encrypted object capture and disposable restore helpers. It rebuilds
members, conversations, files and OpenFGA twice, retaining uploaded/delivered states
and original addresses. Existing event and integer-cent budget comparisons remain.
An in-process HTTP server permits only GET and uses the existing file list/view
handlers. The reader gets the original bytes; another member or silo gets none.
Later turn activity preserves reads, while a recorded member removal refuses them
even with unchanged read tables and OpenFGA. These later fixture events are outside
the archive comparison. No admission or product access rules change.

Guards count upload, scan, delivery, scheduler, computer-credential, model-start and
tool-dispatch entry calls. Each is exercised before resetting its count. Replay
requires zero calls. Uncertain event or object restoration starts neither replay
nor the read server. The [receipt](../../docs/process/p5-9-pr3/receipt.md) stays PARTIAL:
volumes, CNPG/WAL, coordinated backup, pinned package rollback and live recovery
remain NOT RUN. The HTTP fixture does not qualify admission reopening.

### Checked recovery before fixture replay

P5-9 PR 4a replaces both manual restore calls with the combined helper after the
same HandlerRuntime interruption. The fixture supplies two distinct event sources:
the unchanged archived history and a current copy with a later memory deletion.
Both current key folders carry the deletion markers. A surviving fact still has
usable material. The helper completes custody checks before either rebuild starts.
Two rebuilds compare event order, full rows, rights, file bytes and exact cents.
The recorded memory deletion never enters the archived event comparison.

The home exporter checks synthetic Kubernetes replies and the actual event history.
The next fixture increment below captures two homes. Removing a retained home
from both the saved inventory and its files refuses before either target changes.
This validates the saved inventory; it does not restore a mounted home.
Missing custody, recreated material in both key folders, a changing inventory,
corrupt bytes and mixed attempts refuse. Lost event/object completion preserves
saved bytes, starts no replay or read server and never retries restoration.
Existing ahead-checkpoint comparison tests and later reader revocation/activity
checks remain in place. All effect probes are exercised before their counts reset.

The [receipt](../../docs/process/p5-9-pr4a/receipt.md) records the fixture checks.
Recovery remains PARTIAL. CNPG/WAL, mounted restore, credential renewal, reopening
and a pinned-package upgrade remain NOT RUN. There is no new CLI or runtime API.

### Coordinated capture before fixture interruption

P5-9 PR 4b starts from #772, merged as
`6077ef801cd23bb8b21a1424ded2cd348e1ce813`. The fixture replaces its separate
collectors with `collectBackupCapture`. It seeds two distinct non-empty homes
through `recovery-homes.ts`, reuses that helper's synthetic readers, and gives
capture two separate empty NATS readers. Checked recovery receives the exact
`events`, `objects` and `homes` directories from that capture. Its registered
restore target is separate from both capture readers.

Both home archives must authenticate before recovery writes to its targets.
Changing either home's authentication tag refuses. Removing a home from the
saved inventory and files, or mixing attempts, also prevents comparisons.
Changing the first saved home while the second is copied refuses the capture.
Writer resumption, cancellation and expiry of the original capture deadline
stop before restore or comparisons. The time test spends 40 seconds in the
object stage, then passes the original 60-second limit in the home stage.
Readers close and their cancellation signals are aborted after capture stops.

The existing 256-event interruption, parked jobs, current deletion history,
revoked-reader refusals and two matching rebuilds remain covered. Lost restore
completion leaves targets isolated without erase or resend. Exercised effect
entry points observe zero replay calls. No production restore or export changes.

The [receipt](../../docs/process/p5-9-pr4b/receipt.md) records this fixture's checks.
Recovery remains PARTIAL: validating homes does not restore mounted volumes.
CNPG/WAL, the full manifest, live quiescence, credential renewal, reopening and
pinned-package upgrade remain NOT RUN.

## Memory restore preflight

`memory-restore-check-run.ts` validates custody, the server's private revision-key
folder, before calling `apps/ops/src/replay.ts` for memory. Stop all readers, writers,
cleanup jobs and effect workers on both installations. Keep both key folders fixed
through validation and replay. The flag confirms this operator responsibility;
stable event positions alone cannot prove it. The operator must identify the
trusted current source. An archive's inventory is never current deletion evidence.

```sh
node --experimental-strip-types infra/package/memory-restore-check-run.ts SILO --confirm-stopped
```

| Setting | Meaning |
| --- | --- |
| `SOURCE_NATS_*` | Existing NATS connection settings for the trusted current source |
| `NATS_*` | Existing projection-reader connection settings for the isolated restored target |
| `SOURCE_MEMORY_KEY_DIRECTORY` | Current source custody, including permanent empty deletion markers |
| `MEMORY_KEY_DIRECTORY` | Candidate custody already prepared outside this command |
| `DATABASE_URL` | Target projection database, opened only after validation succeeds |

The command requires distinct standalone NATS servers and complete event logs from
position 1. The target must be an exact prefix of the source, including event bodies.
Each log is limited to 100,000 events and 64 MiB; each folder to 100,000 entries.
Validation has a 60-second deadline and command setup stops after 65 seconds.
Folders must be owned by the process user, mode 0700, without symlinks. Files must
be owned regular files, mode 0600, with 32 bytes or an empty permanent marker.
Unknown names and pending files refuse. Source and candidate inventories must match
exactly, including markers for identities absent from the archive. No keys are copied.

`memoryErasureHistory` supplies historical dependants and superseded revisions.
Their source and candidate keys must be destroyed, including the next candidate
revision of a forgotten fact. `memoryKeys` checks identities and authenticates
surviving ciphertext. Every live, unreplaced revision must have an available key
in both folders. Matching empty files cannot prove valid custody for a live fact.
All deletion markers, key identities and final folder/history stability checks
finish before any surviving value is decrypted. Authentication must return a value;
a null result refuses. Destroyed material is never decrypted or reconstructed.
Missing, unverified, changing or damaged evidence produces only a fixed refusal.

The isolated test uses the unchanged P5-8 byte restore helper. A separate frozen
source proves old archive bytes; the current source supplies deletion evidence.
Old events with current markers rebuild as unavailable, with no searchable text.
They do not acquire later forget receipts. Replaying twice preserves rows,
checkpoints and markers; the normal rebuild generation increases.

Run `PG_TEST_URL=… nice -n 10 npx vitest run tests/integration/memory/restore/test/memory-restore.test.ts`.
It uses synthetic temporary keys, three disposable NATS servers and a disposable
PostgreSQL database. Guarded child processes count effects and refuse any database
connection on failed preflight. Late-refusal tests also forbid decryption, with a
live fact before a missing deletion marker or a mismatched key identity. They cover
next-revision markers and changes during folder/history validation. Matching empty,
missing and wrong surviving keys are tested in both folders.
Full P5-8, P4-13–17, company/rights recovery, browser
qualification and computer no-disk proof remain NOT RUN. This command cannot approve
reopening an installation. See the [receipt](../../docs/process/p5-12-pr1/receipt.md).

## Recorded connection during package operations

P5-4 PR 4 is split. This first part connects private preparation and browser
forwarding to the recorded package target. `packageConnectionArgs` checks the
current package owner and namespace UID against the owner captured at the start.
It then checks target ownership again before returning the context argument and
`KUBECONFIG` in the child environment. Each of the six Secret creations uses this
check. Preparation and forwarding pass that environment to Kubernetes commands.
Secret creation runs with the private temporary folder as its working directory and uses `--from-file=.`. The folder stays mode
0700 and its files stay mode 0600 until removal after creation. Route preparation
retains its existing target check before each Secret operation.

Helm compares the requested context with the currently checked target before
install, list and uninstall. Kubernetes calls carry the context checked at the start and compare it
with the current target before sending each request. Losing both ownership records
during cleanup also refuses before the next request. Losing a target record while its
package record remains refuses; it cannot switch to `k3d-ocn`. An ordinary R1
package recorded on `k3d-ocn` continues to use that cluster.

`forward.sh` runs `forward.ts`, which rechecks the package and target before
starting a loopback-only forward. The launcher forwards SIGINT and SIGTERM to
its child and waits for it to exit. Command output is withheld and failures use
fixed text, including when Kubernetes includes private values in an error.

R3 installation now checks prepared identities, eligible isolated nodes and an
explicit compatibility review for the server and web image pins. The shipped review
still refuses. The source uses one replica choice across preparation, bootstrap,
runtime and dispatcher. Image promotion and live qualification remain separate work.

The [receipt](../../docs/process/p5-4-pr4/receipt.md) records source checks.
Live placement, rotation and node failure remain NOT RUN.

## Fresh NATS placement observations

P5-4 live1 first part adds `nats-placement.ts` and a bounded Kubernetes collector.
The checker requires raw Node, Pod, PVC, namespace and release metadata, private
endpoints, EVENTS stream information and the existing `checkFresh` input.
Expected ownership comes from the checked claim and target, not the observations.
It checks three distinct node UIDs and hostnames, peer names, bound claims and
volumes, reviewed NATS image references, R3 file storage and two current replicas.
It requires the container's writable `data` claim at `/data`, the explicit
`NATS_STORE_DIR=/data` setting and the reviewed startup command. It compares the
projected `cluster.conf` and selected Secret `nats.conf` with the repository's
reviewed files. Other commands, CLI overrides, changed files and mounts that hide
the store refuse. It checks only these two configuration keys, never a whole Secret.
The EVENTS limits must be `max_msgs=-1`, `max_bytes=-1`, `max_age=0` and
`max_msgs_per_subject=-1`. The summary keeps those four values and each peer's
store directory.
It also applies the inherited empty-data check. It does not prove route handshakes,
conditional writes, replay, sign-in, chat or outside-tailnet refusal.

After a supported fresh R3 install, the collector accepts the original fresh-state
and JetStream stream-info JSON files, then a new output filename. These supplied
files must come from that install; this command does not collect or authenticate
their origin. It checks the recorded target and package before and after reading
Kubernetes. It refuses the shared cluster and owner slot, bounds commands and the
whole run to 60 seconds, and writes only selected checked identifiers with mode 0600.
Every local input read has a 1 MiB byte ceiling before parsing, including target,
package and stack ownership records, image review and the reviewed configuration.
Reads detect growth after the initial size check and refuse non-regular files.
Kubernetes child processes receive the private connection filename through
`KUBECONFIG`, including calls made by the ownership helpers.
It never saves raw Pod settings, Secret data or supplied JSON. Existing output refuses.

```sh
DEV_STACK_ID=1 nice -n 10 node --experimental-strip-types \
  infra/package/nats-placement-collect.ts fresh.json stream.json placement.json
nice -n 10 node --experimental-strip-types --test infra/package/nats-placement.test.ts \
  infra/package/nats-placement-collect.test.ts infra/package/fresh-twice.test.ts
```

The installer still refuses R3. Bootstrap source supports R1 and R3, but the shipped
image has not been qualified with this source. These source checks
do not qualify a live install. See the [receipt](../../docs/process/p5-4-live1/receipt.md) for blockers and remaining work.

## Local operator guide

The [local operator guide and index](../../docs/process/p5-14-pr1/operator.md)
link existing commands and distinguish source checks from live qualification.

## Bound package journeys

`journey-entry.ts PRIVATE_VALUES_FILE` requires a claimed, checked dedicated k3d
cluster. It uses that cluster for two fresh namespaces and fresh storage sets.
It calls `fresh-twice.ts` twice with the fixed `capture.mjs` collector,
while each package and loopback forward still run. At 1280/390 the collector
checks owner sign-in, stub chat and an unauthenticated history request with only
public refusal bytes. It checks ownership before opening the browser.
Results bind the runner revision and Deployment-checked server image to context,
namespace/release UIDs, install time and id, PVCs, PVs and OpenFGA store.
Fresh identities must
not repeat. Screenshots and `package-journey.json` stay in the private claimed slot.
The runner sends the private values filename to preparation and installation through
`PACKAGE_VALUES_FILE` in each child environment. Preparation accepts either that
setting with no positional arguments or one positional filename without the setting.
Missing filenames, extra arguments and supplying both forms refuse before preflight
with the safe reason code `invalid_values_arguments`. Use only one form; never pass
a positional filename when `PACKAGE_VALUES_FILE` is set. Preparation and the
installer run preflight from the values file's folder, passing only its basename.
Helm template and install use the same folder and basename. Preparation and browser
forwarding send the private kubeconfig filename to kubectl through `KUBECONFIG`.

`chart.test.mjs` runs preparation's real main function and preflight using the journey
environment setting. `cnpg-install.test.mjs` runs the real installer, preflight and
Helm template with synthetic cluster replies. Both inspect every child argument and
refuse the private directory. The journey ordering fixture still replaces preparation
and installation; these separate tests check their descendants.
The receipt says PARTIAL. Collector or cleanup failure prevents the next install.
The [receipt](../../docs/process/p5-11-pr1/receipt.md) gives the later claim-based
command, source checks and live blockers. Fixtures and Stage B captures cannot
replace live packaged checks. Full inherited product acceptance remains NOT RUN.

`journey-entry.ts --budget` checks a single fresh installation with
`models: { mode: provider, qualification: true }`. Prepare it with the exact
checkout's approved images and private values using the
[operator commands](#local-operator-guide). Run `package-check` and start the
loopback forward before running the browser check. The runner requires the claimed
namespace and the separate qualification stand-in before it begins provider setup.
Direct Playwright API requests keep the browser's session and use a fresh HTTP
connection for each read or command through the forward. The driver checks
those replies before it reads their JSON. Before reporting success, the driver
checks that each required page and API operation supplied inspected replies.

The owner connects the provider in Settings. A separate admin sets the paying
group's monthly ceiling to 500 cents in Spending. At 1280 and 390 px a member
opens a shared assistant session once its saved change is applied and gets a
completed reply using the memory-free option. The driver checks that member
action history keeps the amounts private. It opens admin Change history for the
same turn and captures its 1-cent charge. Spending shows
the new settled total in whole euro cents.
The admin saves a ceiling one cent below the total. Chat shows the monthly limit
for the next turn, and the stand-in's `/journey-counts` counter stays the same.
It counts every request to a `/v1/` route before checking the route or key.
The browser fixture in `journey-budget-observations.test.ts` runs the same driver with
controlled replies. It changes one result at a time. A wrong tariff, a different increase
in spending, a lowered ceiling equal to spending or another provider request after refusal
must each fail the journey. Lowering the ceiling exercises refusal after a change by an admin.
The gateway tests separately check a completed call that takes spending over the limit.

The disclosure check covers local and installed Helm values, manifests and the logs of
every regular and initialisation container in the server and stand-in pods. The driver
loads the synthetic credentials before checking for restarts. It checks again after
sign-in and welcome, before deliberately replacing a server and at the end of the run.
Kubernetes normally retains [only the latest previous log](https://kubernetes.io/docs/concepts/cluster-administration/logging/#log-rotation).
The driver reads each newly stopped instance while it is available. If two restarts
occur between checks, the earlier log is missing and the run fails.

The driver compares pod identities and resource versions, container identities and
restart counts before and after each scan. It keeps these details in memory.
Before replacing the server, the driver supplies its last checked UID and resource
version as [deletion preconditions](https://kubernetes.io/docs/reference/kubernetes-api/definitions/delete-options-v1-meta/).
If the server changes after the scan, the request fails and the driver stops.
Only a successful deletion and wait allow the old server to disappear from later checks.
The result counts current logs in that scan
and all previous logs checked so far. A failed read or missing server or stand-in
output stops the run. A successful read can be empty for a quiet container.
`journey-provider-artifacts.test.ts` covers two restarts, a gap, a key in the first log,
a missing pod and a restart during a scan.

Copy the masked screenshots and `result.json` from the slot's
`package-budget-journey` directory before `package-down` and `down.sh`. On failure,
keep the private step diagnostics and sanitised startup and service logs before
teardown. Qualification makes zero paid calls.

## Company acceptance checklist

The [company checklist](../../docs/process/p5-13-pr1/checklist.md) maps every
P4-28 acceptance/refusal set to `company-qualification.ts`. It reads existing
private records; it starts no services and writes no qualification receipt.

```sh
nice -n 10 node --experimental-strip-types infra/package/company-qualification.ts "$PRIVATE_MANIFEST" "$SOURCE_SHA" "$SERVER_IMAGE"
nice -n 10 node --experimental-strip-types --test infra/package/company-qualification.test.ts
```

Each assertion links every required subcondition to a `company-results` JSON file.
The fixed list in `company-conditions.ts` includes each screen state, feature receipt,
child crash boundary and native memory location during execution, kill/resume and replay.
Each result records its own outcome and links non-empty supporting files. Its file
must match the source, image, install and width. The [input contract](../../docs/process/p5-13-pr1/checklist.md#input-and-result)
names the fields and limits. Missing or refused proof names the untested subcondition.

Binding and freshness checks apply separately to each install. Rejected freshness
leaves that install's dependent conditions NOT RUN. Valid results from the other
install remain visible. Binding errors name the field without its supplied value;
reused identities have a separate shared blocker.

Exit zero means submitted records cover the checklist, including synthetic test
records. The output still says PARTIAL; it does not establish live qualification.
Exit one lists missing/refused evidence. The [source receipt](../../docs/process/p5-13-pr1/receipt.md)
records checks and outstanding native-memory, company-credential and routine proof.

## Mounted NATS inputs before installation

`check-nats-inputs.ts` checks the actual NATS and runtime-files Secrets collected
by the installer, for both R1 and R3, before Helm rendering or installation.
The server certificate must have subject `CN=nats`, exactly the DNS names `nats`
and `localhost` and IP address `127.0.0.1`, and only the server TLS usage.
Command, projection and dispatcher certificates must have their exact role as
common name, no extra alternative names and only the client TLS usage.
All four certificates must be current, must match their private key and must be
issued by the mounted client CA. The CA must be current and self-signed; runtime
and server trust bytes must agree. OpenSSL also checks each certificate's purpose.
R3 retains the comparison with the locally prepared client CA and separate route trust.

The mounted `nats.conf` must match `infra/nats/nats.conf` byte for byte. This is a
fixed package policy, including comments and whitespace; custom configuration is
refused. It protects the store directory variable, verified client TLS, accounts,
imports, exports and permissions, including against extra includes or duplicate
settings. The server must listen on `0.0.0.0:4222`, store data in `/data` and use
`/tls/ca.crt`, `/tls/server.crt` and `/tls/server.key`.
Runtime and dispatcher command connections must use `tls://nats:4222`, the command
certificate, key and seed under `/run/opencrane/files`, and `_INBOX.command`.
Optional bootstrap overrides must agree. All five public NKeys must be valid,
distinct user keys. Each mounted role seed must match its public key.

Only fixed public certificate filenames enter OpenSSL arguments. Temporary files
are private and removed afterwards. Credential values, errors and private host
paths are withheld from output. The installer tests use generated certificates,
real NKeys and the shipped configuration. Separate cases change each mounted
identity's key, dates, names, usages, CA status and issuer, then check refusal
before any Helm command. Expired and future fixtures use explicit ordered dates.

## Raw computer home restoration fixture

P5-9 PR 5a adds `computer-volume-restore.ts` and `upgrade-recovery-home.test.ts`.
`provisionComputerHomeTarget` creates and registers a new private temporary directory
for one complete home identity, silo and attempt. The caller owns its eventual cleanup.
Only that returned object can be used; copied objects and replaced or occupied
directories refuse. A newly created directory cannot be an existing source home.
The target identity includes its device, inode, timestamps, permissions and owner.

`restoreComputerVolumeBackup` takes the archived NATS source, home-check options,
registered targets in inventory order and the caller's original `captureBounds`.
Options also require stopped writers, disabled effects and the trusted current memory
source with both key directories. The helper consumes all targets before validation.
It has no CLI, mounts, extraction, replay or reopening operation.

The existing version-2 checker authenticates every home before invoking an optional
internal delivery callback. Without that callback it still discards each plaintext
chunk. With it, the checker owns at most 64 MiB of retained plaintext plus one chunk
and erases the buffers after delivery succeeds or refuses. Authentication failures,
cancellation and deadline expiry also erase them. The callback cannot outlive cleanup.

Delivery checks current key deletion records against the archived event history,
then rechecks the source history, private input identities, descriptor and original
deadline. Every target must still be empty and match its registered binding before
any file is opened for writing. The writer creates `home-image` exclusively with mode
0600, writes bounded chunks, flushes them and compares bytes read from the same file.
All readback buffers are erased too. Failures preserve saved files and consume the
whole attempt: there is no retry, erase, reopening or later home writer.

Only confirmed delivery returns `{ kind: 'home-image-bytes-only', homes, byteCount }`.
The result and fixed errors contain no private paths or contents. The helper starts
no process and creates no event or API field. It uses Node's existing standard library.
The existing combined event/object restore result remains unchanged.

The [receipt](../../docs/process/p5-9-pr5a/receipt.md) records this PARTIAL result.
Mounted filesystem restoration, CNPG/WAL, package upgrade, reopening and fresh-install
qualification remain NOT RUN. Existing image pins, preflight gates and chart settings
are unchanged. Synthetic home readers do not establish live volume ownership.

## npm inventory

The [npm record](../../docs/process/p5-4-images14/npm.json) keeps approval BLOCKED.
Its compressed inventory lists exact source, official and candidate paths, packages, versions,
licence labels and notice hashes. Labels grant no approval. The
[receipt](../../docs/process/p5-4-images14/receipt.md) explains missing metadata and differences.

```sh
nice -n 10 python3 docs/process/p5-4-images14/check-npm.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

The checker reuses unchanged candidate and signed Node checks. It compares Git,
release source, the official Linux x64 archive and every candidate layer without
extracting paths or following links. Changed sets and malformed inputs refuse with
fixed text. The saved candidate has none of the expected npm paths, so its check
refuses. This is no copied-code absence proof. `scripts/p5-4-images14.test.mjs`
runs the small authentic fixtures in CI.
Dependency grants, copied-code origins, source differences, service/logo/font/trademark
questions, vulnerabilities, source-bound R3 and fresh/live approval remain unresolved.

## npm source difference

The [difference record](../../docs/process/p5-4-images15/difference.json) binds the
[npm inventory](../../docs/process/p5-4-images14/inventory.json.gz) and the saved
candidate record by SHA-256. Its [checker](../../docs/process/p5-4-images15/check-difference.py)
reuses the signed Node, exact Git and release-source, official archive and candidate
checks. It then reads both candidate layers and the archived Dockerfile again. The
source-only test-file set and official launcher-link set are compared as exact rows,
including file hashes and link targets. The candidate archive and source archive are
hashed again after inspection to refuse a changed file.

```sh
nice -n 10 python3 docs/process/p5-4-images15/check-difference.py \
  /tmp/p5-4-images4 /tmp/p5-4-images6
```

The source-only files are absent from the official archive and candidate scope. The
two launcher links are present in the official archive and absent from the candidate.
Both candidate layers lack the full 1,966-entry official npm tree. That remains a
BLOCKED candidate inventory, including its real npm check refusal. Nothing here
proves that other copied code or dependencies are absent. Licence grants, complete
vulnerability clearance, exact-source R3 and image promotion remain blocked. The
[receipt](../../docs/process/p5-4-images15/receipt.md) gives the exact boundary and
own check results. `scripts/p5-4-images15.test.mjs` runs the refusal fixtures in CI.

## Typanion source review

The [typanion record](../../docs/process/p5-4-images16/grant.json) names one
Corepack 0.34.6 range. Its [checker](../../docs/process/p5-4-images16/check-typanion.py)
uses the existing signed Node, Corepack inventory, archived Dockerfile and both
candidate layer checks. It compares the exact public Git revision with a saved
source archive and the retained range. The upstream README carries complete MIT
terms and attribution. The Git tree has no built module, and the published npm
module differs from the retained bundle range. The build change is unproved, so
this grant stays BLOCKED. The [receipt](../../docs/process/p5-4-images16/receipt.md)
records the boundary. `scripts/p5-4-images16.test.mjs` runs the refusal fixtures.

## Reset development conversations

Conversation encryption is deferred. New messages, replies, reasoning summaries,
child results, redacted command previews, approval reviews and routine instructions
are plaintext event fields. Their shared text rule refuses NUL and unpaired UTF-16
surrogates before append. Current membership and conversation permissions still
protect browser and file reads. Event logs, database dumps and backups contain
readable conversation data and belong in private operator storage.
Memory facts and personal survey answers keep their separate encryption.

No customer data requires conversion. Stop and remove the package in your claimed
secondary slot with `infra/dev-stack/run.sh package-down --id "$DEV_STACK_ID"`.
Prepare a fresh installation using `package-prepare`, then `package-up` for that
same slot. The ordinary development install uses `infra/dev-stack/up.sh --fresh`
instead. Both replace development data; keep any needed old fixture with its old
software and keys separately. Do not replay old encrypted conversation events into
this version or reuse those backups. Create a new backup baseline after the reset.

## Host disk protection

Before any Helm command, `installPackage` runs a short-lived probe on **every**
node returned by the recorded cluster, including control-plane and tainted nodes.
Image preflight first verifies the exact-source CI approval. Each probe uses that
installation image, no service-account token, no added
capabilities and read-only mounts of host `/proc`, `/etc`, `/sys` and `/dev`.
It removes the probe Pod even on failure. Unreadable settings refuse installation.
The probe never changes swap, sysctls, crash reporters or host files.
After an accepted check, the installer saves its time, node names, UIDs and
refusals under `hostPreflight` in the private `package-owner.json` installation
record. Without an override, `package-up` prints each failing node's F1/F2 fix
and stops before Helm.
Explicit host refusals carry `HostCheckRefused.reason` from the named
`HostRefusalReason` union: `unsafe_settings`, `unknown_override` or
`unverifiable_host`. Only `unsafe_settings` exposes the fixed per-node F1/F2
advice through the package command; other errors keep the generic safe message.

Local k3d nodes share their Docker host's kernel and swap. The installer also
checks that underlying host after verifying local running node containers through
a Unix Docker endpoint. It compares each API node UID with the UID returned by
that local cluster's server, so matching names cannot authorise a remote cluster.
A remote Docker endpoint is refused for this local check.

F1 requires one of these configurations on **each production host**:

- Disable swap now and remove swap entries from `/etc/fstab` and swap units so it
  stays off after reboot. Verify `/proc/swaps` contains its header only.
- Use a dedicated swap block device opened with a fresh random key every boot.
  The accepted `/etc/crypttab` row is
  `cryptswap DEVICE /dev/urandom plain,swap,cipher=aes-xts-plain64,size=256`.
  Replace `DEVICE` with that dedicated device. Use only `/dev/mapper/cryptswap`
  as swap in `/etc/fstab`; do not activate its unencrypted backing device.
  The probe matches each active swap device to its sysfs `CRYPT-PLAIN` mapping
  and its unique crypttab row. Persistent key files, LUKS, missing mappings and
  extra crypttab options refuse. Reboot before production qualification.
  Configuring this destroys previous swap contents; do not use a data partition.

See the [systemd crypttab contract](https://www.freedesktop.org/software/systemd/man/crypttab.html)
for random-key swap. A disk encrypted with a persistent key does not meet F1.

F2 requires crash dumps to be off. Disable apport and any other host crash
reporter, including systemd-coredump socket activation where installed. Remove
any competing sysctl files that restore a reporter pipe. Save these exact lines
in `/etc/sysctl.d/99-no-core.conf`, apply them with `sysctl --system`, and reboot
to check persistence:

```ini
kernel.core_pattern=
kernel.core_uses_pid=0
```

An empty pattern alone is insufficient: a PID suffix can still create hidden
`.PID` core files. Container core limits alone cannot stop a host pipe reporter.
All reporter pipes and file patterns are refused, including `/dev/null` and
reporters configured to discard output: this check cannot prove their downstream
storage behaviour. The empty-pattern configuration is the supported way to keep
host dumps from persisting. See the [Linux core contract](https://man7.org/linux/man-pages/man5/core.5.html).

### Rerun the production disk probes

On each production node, from this checkout, run after applying settings and again
after reboot, with no override:

```sh
nice -n 10 node infra/package/preflight.mjs --host
```

This reruns the F1 swap and F2 crash-dump checks from the
[P4-14 record](../../docs/process/p4-14-private-turns-evidence.md).
Exit zero prints `PASS F1 and F2`; any other result names the exact fix.
Save the node identity, boot identity (`cat /proc/sys/kernel/random/boot_id`), UTC
time, command, output and exit status as production evidence. Inspect
`/var/crash` and `/var/lib/systemd/coredump` before and after the P4-14 fault/disk
qualification and retain its canary inventories: a settings PASS alone does not
qualify private turns or prove old dumps have been removed. The existing private
memory qualification has stricter requirements and never accepts this override.

### Accepted local exception

The owner accepted swap and apport on the dev box on 12 October 2026 in
[#366](https://github.com/elewa-git/opencrane-new/issues/366). Do not change this
box's host settings. To install on a claimed local spare slot, opt in for that
one command:

```sh
OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366 \
  infra/dev-stack/run.sh package-up --id "$DEV_STACK_ID" --values "$PACKAGE_VALUES_FILE"
```

No launcher, chart or saved setting enables this by default. It requires verified
local k3d nodes, prints `HOST RISK OVERRIDE` and every accepted refusal, and saves
`hostPreflight.override: "accepted-dev-box-366"` with the failed checks in the
installation record before Helm runs. Unknown override values refuse. Keep that
record's host-check fields and the command log with the install receipt. This is
an accepted local gap, never a production F1/F2 PASS.

## Scheduled pilot backup

The ordinary standalone package schedules `pilot-backup` at 02:00 UTC daily. It
uses one NATS server and PostgreSQL's existing `pg_dumpall`, including every
non-template database (`projections`, `handlers`, `openfga` and `postgres`). The
separate `backups` PVC holds private mode-0700 sets under `/backups/sets`. It is
never the live `files` bucket or its volume. This local copy does not protect
against losing the developer machine. Computer homes are excluded.
The CNPG and three-peer previews do not emit this pilot schedule.

The Job records the replica count of each [writer](pilot-writers.ts) and identifies the
one ready `models` container in the Server Pod. It stops Server, Admin API and the
dispatcher and waits for their Pods to disappear. Admin API can have several replicas.
The Job restores each saved count even after a failed pause.

[Writer shutdown](writer-shutdown.ts) reads the Pod list version before scaling.
After deletion, it asks Kubernetes for changes from that version, restricted to the
original Pod name and namespace. The watch runs for two seconds to read history that
already exists. Reject an expired version, lost watch, restart, replacement or missing
deletion. The exact Pod UID and container ID must end with code zero and the
[launcher's acknowledgement](../dev-stack/secondary-models.ts). Ignore earlier
container exits. Keep private status details and command output out of failure logs.

Only the backup role gains permission to watch Pods in this namespace. The check
needs no access to logs, extra commands in running containers or Secrets.
[Backup tests](scheduled-backup-source.test.ts) check rejection before capture,
restoration of paused replicas and the absence of a published manifest on failure.
This check covers a planned stop. It cannot recover usage lost with a crashed Pod.

Computers have no working gateway during the backup. The Job lets all installed
primary and secondary projections reach the recorded event sequence, then
stops them and OpenFGA. It closes its own checkpoint connections before it checks
for other database clients. It refuses any remaining client or restarted writer.
The manifest records the dispatcher checkpoint; queued effects remain held while
the dispatcher is stopped. Operators must not change workloads, write directly to
stores or run Helm concurrently with this maintenance window.

While writers stay stopped, the Job calls `collectEventBackup`, dumps databases
without role passwords, copies objects in `files` through the short-lived lease,
and encrypts the member key folders. It checks the stream identity, retained range and
checkpoints again before resuming through normal service startup. The file read
table lists the objects named by the events. The Job checks it while writers
are stopped. Every saved object must have a matching reference, byte count and
SHA-256. A reference without its object also fails the backup. PostgreSQL's
LSN identifies the start of this stopped interval; background WAL maintenance can
continue, so it is not a promise that the physical WAL bytes remain unchanged.
`backup-bytes.ts` supplies the shared SHA-256 rule for scheduled, component and
object capture. All four parts share the backup id and event sequence. Their manifest includes
integer byte counts, SHA-256, capture timestamps, image pins, chart version,
event stream configuration and positions, database names, LSN and the saved OpenFGA
store and model references, and an object
inventory with each key, size and checksum. The `files` part is UTF-8 JSON lines;
each line adds base64 `data` to that object's inventory entry.

The `member-keys` part includes the personal and Memory key files and the empty
markers for erased Memory revisions. It uses AES-256-GCM with a random nonce
and binds the ciphertext to the silo, backup ID and event sequence. The catalogue
checks its size and SHA-256 without the encryption key. Restore also checks its
authentication tag before it writes any key file. Each folder is limited to
50,000 entries and its encrypted archive to 16 MiB. A failed key check prevents
publication. Recovery requires current deletion evidence as well as the old set.
It replaces archived Memory keys with the current empty markers before replay,
so a fact forgotten after the backup stays unreadable. Protect and retire older
sets under the pilot's retention rules.

The Jobs get a separate key from the `pilot-backup-key` Kubernetes Secret, field
`credential`. For a retained pilot, the operator supplies a raw 32-byte key in
an owner-only mode-0600 file via `PACKAGE_BACKUP_KEY_FILE` at private preparation
and retains it in the secret store. Local preparation generates a private key
in the claimed slot when no file is supplied. Slot teardown discards that
file. Before updating an existing pilot from an older package, create this
Secret in its namespace from the operator's file:

```sh
kubectl --kubeconfig "$SOURCE_KUBECONFIG" --context "$SOURCE_CONTEXT" -n "$source_namespace" \
  create secret generic pilot-backup-key --from-file="credential=$PACKAGE_BACKUP_KEY_FILE"
```

Only after all parts succeed and every restored deployment is ready does an atomic
directory rename publish the set. Publication and the catalogue both enforce a
1 MiB manifest limit and at most 10,000 objects. The catalogue ignores hidden interrupted sets
and verifies every saved part against the manifest before listing or showing it.
A failure publishes nothing, removes only this run's temporary output and restores
saved replica counts. It attempts every saved restart even if one fails. Scaling each
deployment has a five-second limit. After all scale attempts, it checks every
deployment with a 60-second rollout wait, concurrently, with a 65-second process
limit. Recovery is separate from the capture deadline and takes at most 115 seconds
for the ten services, including after a failed part or expired capture. A failed
resume prevents publication and retains the maintenance lock and private set,
even when writing or syncing the `resume_failed` marker also fails. The existing
lock still identifies the run. The failed Job reports maintenance explicitly;
`resume_marker` means that restart and marker storage both failed. Scheduled Jobs
never retry automatically. The CronJob forbids overlap; an exclusive volume lock
also refuses overlapping manually triggered Jobs. A hard kill leaves its lock
and private partial set, possibly with writers stopped. An operator must inspect
the Job, restore the ten saved service replicas to one, and remove only the failed
run's hidden set and lock before scheduling again. Never treat partial bytes as a
complete backup. The Job has a six-minute Kubernetes deadline; collection uses
four minutes, with existing event snapshot limits of 60 seconds and 64 MiB.
Storage listing, requests and response bodies share an abort deadline. File content
is limited to 64 MiB, and each saved part to 128 MiB. Larger pilots
need a separate storage design before these limits change.

Use the slot's recorded Kubernetes context and private connection file, then run:

```sh
namespace="opencrane-package-$DEV_STACK_ID"
kubectl -n "$namespace" create job --from=cronjob/pilot-backup backup-manual
kubectl -n "$namespace" wait --for=condition=complete job/backup-manual --timeout=360s
kubectl -n "$namespace" logs job/backup-manual -c backup
kubectl -n "$namespace" exec deployment/backup-catalogue -- \
  node --experimental-strip-types infra/package/scheduled-backup-run.ts list
kubectl -n "$namespace" exec deployment/backup-catalogue -- \
  node --experimental-strip-types infra/package/scheduled-backup-run.ts show BACKUP_ID
kubectl -n "$namespace" get jobs
```

`list` and `show` return the checked manifest JSON. Failed commands log only a safe
stage classification. Neither manifest nor logs include credentials, database role
passwords or Secret contents. Connection settings, object-owner credentials and
the backup encryption key come from separate Kubernetes Secret references.
Treat backup bytes as private operator data, including the uploaded file content.

No image or runtime dependency is added. The existing licence inventory covers
the application image (Node: MIT with reviewed bundled notices; kubectl:
Apache-2.0; MinIO SDK: Apache-2.0; pg: MIT), PostgreSQL image and its dump tool
(PostgreSQL License, reviewed PGDG helpers and Debian main), NATS image
(Apache-2.0) and MinIO image (AGPL-3.0, with reviewed Go notices and Debian main).
See `licence-inventory.json`, `package-debian-main.json` and
`object-notices.json`. Every changed application image still needs the usual
source, layer, licence and promotion checks before installation.

## Folders

| Folder | What it does |
| --- | --- |
| [chart](chart/README.md) | Describes the local installation and its required settings. |
| [chart/templates](chart/templates/README.md) | Describes the programs, storage and network rules to install. |

Catalogue `list` and `show` commands load only backup-file validation. They do not
load capture clients or require connections to running services.

## Current Memory deletion evidence

An old backup cannot say what a member forgot afterwards. Recovery therefore needs
an export from the source's current Memory storage and event log. The operator
supplies that trusted source. An old backup or an earlier export is not current
evidence. If the current source is lost and no current evidence is available,
recovery stays closed. This command does not claim to protect against loss of
both the source and its separate current evidence.

The operator suspends scheduled backups, stops Server, Admin API and the dispatcher, and waits
for their Pods to disappear. The source stays stopped until recovery completes.
An export Job uses the ordinary backup Job's image, permissions and read-only key
mount. It verifies all three deployments are stopped. It reads at most 100,000 events
and 64 MiB of Memory event metadata within 60 seconds. It checks recorded erasures
against all revisions, historical dependent copies and their reserved next revisions.
It authenticates surviving values and refuses incomplete deletion.

The Job writes `current-member-keys` and `current-memory-events.json` into
`/backups/sets`, with file mode 0600. The key archive uses the same authenticated
encryption as the backup. Its encryption check binds the exact event-file bytes,
the silo and current event position. Changing the event file invalidates the key
archive, even if the silo and position stay the same. Recovery
opens a temporary private copy of the Memory keys on the Job's memory-backed disk,
checks it, then removes it. These files stay beside the selected backup set in
the export archive. The existing catalogue can copy them without mounting live keys.
The export refuses existing output; an operator inspects a failed export before
removing only its incomplete output and running it again.

Using the checked source connection and namespace from the backup instructions:

```sh
source_kubectl() {
  kubectl --kubeconfig "${SOURCE_KUBECONFIG:?Set the source connection file}" \
    --context "${SOURCE_CONTEXT:?Set the source context}" -n "$source_namespace" "$@"
}
source_kubectl patch cronjob pilot-backup --type=merge -p '{"spec":{"suspend":true}}'
source_kubectl scale deployment/server deployment/admin-api deployment/worker-dispatcher --replicas=0
source_kubectl wait --for=delete pod -l 'app in (server,admin-api,worker-dispatcher)' --timeout=60s
source_kubectl create job --from=cronjob/pilot-backup memory-evidence \
  --dry-run=client -o json > "$PRIVATE_DIR/memory-evidence-job.json"
node --input-type=module - "$PRIVATE_DIR/memory-evidence-job.json" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const filename = process.argv[2];
const job = JSON.parse(readFileSync(filename, 'utf8'));
const containers = job.spec.template.spec.containers;
for (const container of containers) {
  if (container.name === 'backup') {
    container.command = ['node', '--experimental-strip-types',
      'infra/package/scheduled-backup-run.ts', 'current-memory'];
  }
}
writeFileSync(filename, JSON.stringify(job), { mode: 0o600 });
JS
source_kubectl create -f "$PRIVATE_DIR/memory-evidence-job.json"
source_kubectl wait --for=condition=complete job/memory-evidence --timeout=120s
source_kubectl logs job/memory-evidence -c backup
```

A successful export reports that current Memory deletion evidence was exported.
The source remains stopped. The restore checks the event metadata and encrypted key archive
again before installing keys and before opening the site. Its journal binds the
resulting Memory key inventory to this restore, so a different export cannot be
substituted during a resumed run.

## Restore one pilot backup

Restore only a completed scheduled pilot set into a new, empty installation.
Use the same chart and all eight immutable images recorded by that set, its model
mode, silo identity, sign-in issuer and organisation, and original person subject mappings.
Supply fresh service credentials, the original backup encryption key and current
Memory deletion evidence from the stopped source.
The encrypted key part returns access to the saved survey answers, personas
and surviving memory facts. The separate current Memory evidence keeps later
forgets, corrections and their dependent copies unreadable. A missing or incomplete
copy prevents recovery. Computer homes are outside this backup.
Checksums detect changed bytes; manifests are unsigned. Keep the entire set in
trusted private operator storage. Older package versions require their own software.

The target starts with `package-prepare` in a claimed secondary slot. Its private
values use `pilotRestore: { enabled: true, backupId: BACKUP_ID }` for `package-up`.
Restore mode omits bootstrap, holds server, OpenFGA and workers at zero replicas,
suspends scheduled backup and omits the model gateway. Storage services start on
fresh volumes. Do not run ordinary fresh-install checks before recovery completes.
A regular installation is refused as non-empty, without stopping its readers.

Stop the source and export its current Memory deletion evidence before recovery.
Copy the complete checked set and that evidence from the source catalogue into
private operator storage. Keep the source stopped through recovery.
In the destination, copy that directory to `/backups/sets/BACKUP_ID` through the
restore-mode catalogue. Preserve directory mode 0700 and file mode 0600, owned by
uid 1000. The same archive includes `current-member-keys` and
`current-memory-events.json` beside the backup ID directory. Then stop the catalogue and wait for its Pod to disappear. Do not run
Helm, change workloads, edit restored data or write to the stores during recovery.
After the [checked archive import](#pilot-backup-and-recovery-commands),
set `RECOVERY_CONTEXT` and `RECOVERY_KUBECONFIG` to the context and connection
file recorded for the recovery slot. `DEV_STACK_ID` is the recovery slot.

```sh
(
  set -eu
  recovery_namespace="opencrane-package-${DEV_STACK_ID:?Set the recovery slot}"
  recovery_kubectl() {
    kubectl --kubeconfig "${RECOVERY_KUBECONFIG:?Set the recovery connection file}" \
      --context "${RECOVERY_CONTEXT:?Set the recovery context}" -n "$recovery_namespace" "$@"
  }
  recovery_kubectl scale deployment/backup-catalogue --replicas=0
  recovery_kubectl wait --for=delete pod -l app=backup-catalogue --timeout=60s
  recovery_kubectl create job --from=cronjob/pilot-restore restore-manual
  recovery_kubectl wait --for=condition=complete job/restore-manual --timeout=600s
  recovery_kubectl logs job/restore-manual -c backup
)
```

The Job reads the set through a read-only mount and validates private regular files,
part checksums, exact package versions, timestamps and complete inventories before
mutation. A missing key part, a missing encryption key or an authentication failure
reports `member_keys_unavailable`. The Job requires empty member key folders and
no event stream, application databases, application roles or uploaded objects.
An advisory database lock excludes concurrent runners. A durable
mode-0600 journal in `/restore/state` on `pilot-restore` binds the manifest digest
and the checked Memory key inventory to the service-account and volume identities
before any data is loaded. Keep the volume root group-managed
and its state directory private. This lets Kubernetes skip recursive permission
changes on remount, so journal files keep mode 0600. The ten-minute Job deadline bounds
an eight-minute operation; native events retain their 60-second and 64 MiB limits.

Recovery first checks current Memory history and keys. It refuses another silo,
history older than the backup, missing keys, unfinished recorded deletions and
missing deletion markers. Surviving current keys must match the archived keys.
It replaces archived Memory keys with every current empty marker, including markers
for unpublished revisions. It installs those checked key folders, then transfers the native event
snapshot and verifies event identities, subjects, positions and retained range.
It then loads all four databases with SQL
errors fatal and renews application role credentials. It rebuilds the sixteen
base projections, including add-on requests and personal tool permissions. New
backups also include the routines projection in a separate database. Older stand-in
backups without that checkpoint remain readable. Provider restores require it.
Restore checks that the set has exactly the recorded checkpoints, plus Memory and
the dispatcher, and compares
public content tables with the dump. It authenticates saved onboarding data and
rebuilds Memory using the restored keys. Only replayed content becomes readable.
The saved dispatcher checkpoint stays held.
OpenFGA is rebuilt from events and checked against the saved rights. The source LSN
must match the manifest; logical restore does not recreate a physical WAL position.
Finally, the Job checks the exact event-backed file inventory, uploads original
object keys and reads every size and SHA-256 back. It does not rescan historical files.
New uploads on ordinary installations keep the normal scanner checks.

Final verification checks current deletion evidence and both private key folders again,
and repeats native history,
projection, rights and file comparisons.
Only then does the Job open the server for authenticated reads and mark completion.
The server refuses API writes, including owner claims, with `restore_read_only`.
Its NATS identity cannot append. The restore account can scale only server and
OpenFGA; it can inspect workers and the catalogue but cannot start them. Approval reads compute terminal state without saving it.
Dispatcher, models, tools, routines, computers and scheduled backups remain held.
Sign-in uses the restored membership and does not create another owner. Use the
normal conversation and file routes to verify authorised and denied reads.

After interruption, keep restore mode and the same volumes, set and credentials.
Create another Job from the same CronJob. The journal resumes owned stages;
partially loaded databases are reset only within that recorded empty installation.
The journal records a native attempt before sending bytes. An uncertain native
completion is checked by readback, without retransmitting. If an interrupted attempt
has no complete readable stream, recovery refuses and needs operator investigation. Existing file objects must already match their checksums. A
completed rerun briefly closes reading and verifies again without reloading data.
A different set, replaced volume, foreign content or concurrent runner refuses.
Runtime patches use mode-0600 files in the Job's private memory-backed temporary
directory. Only filenames enter arguments; patch values stay private. SQL enters
PostgreSQL through stdin. Each patch file is removed after its command.
Failures report a safe stage and reason, retain their internal cause and leave
writers held. Inspect the failed Job and journal; never delete them to bypass an
empty-target refusal. There is no command here to release effects after recovery.
