# Isolation

The `@opencrane/isolation-qualification/checks` entry point lists nine
checks and both required qualifications. Keep their order for receipt checks.

For people, read [README.md](README.md) first.

## Saved web domains

Import [readEgressDomains](network/egress/src/egress-domains.ts) from
`@opencrane/isolation-network-egress/domains`. It reads the latest position
on the silo's policy stream and then reads that exact event. Both operations
share the caller's deadline. Position zero returns an empty list. A missing
event at a non-zero position, a different silo or the wrong event type fails.
The caller checks permission before using or changing the list.

The server and deployment collector use `@opencrane/isolation-qualification/deployment`.
`readDeploymentQualification` checks the silo and requires a complete passing result
with distinct receipt digests. It checks the container identity and event stream
creation time again. Call `confirm` before use to detect a changed target or result.
The collector alone runs the journeys and saves the result.

## Computer lifecycle

Extend `SandboxClient` from `@opencrane/isolation-workloads-kubernetes` in
[Server](../../apps/server/src/computers/sandbox.ts) and
[Ops](../../apps/ops/src/worker/sandbox.ts). Pass the kubeconfig path and
namespace. The pool defaults to `computer` and storage to `10Gi`.
Both apps run `kubectl` with the command arguments and limits supplied by Isolation.
Queries allow 30 seconds and 2 MB of output. Writes pass JSON on standard input,
support cancellation and stop after 30 seconds. Isolation checks labels and home volume
ownership before replacing a suspended computer's template. The caller owns
the decision to start or pause. See the [client](workloads/kubernetes/README.md).

## Personal tool servers

Import `McpKubernetes` from `@opencrane/isolation-workloads-kubernetes/mcp`.
Ops supplies the namespace and [command](../../apps/ops/src/worker/mcp-kubectl.ts).
The worker limits each command to ten seconds and 2 MB of output.
`stop` checks the saved `McpInstanceState` from `@opencrane/projections-tools-instances`. It checks
the workload and Pod identity before scaling down and deleting that run.
Ops chooses when to stop and saves the result. See the
[stop contract](../../apps/ops/README.robot.md#personal-mcp-stop) for the required
labels, conditions for retry and live Kubernetes tests.

## Process protection

Import `prepareServiceProtection(role, ready)` from `@opencrane/isolation-protection/service`.
Server, Computer and the collector import `ProtectionRole` and the `ServiceRole` type
as needed from `@opencrane/isolation-protection/roles`. This gives the collector the
same process names without loading the native helper.
The helper disables process dumps once, then checks identity, core limits and
dumpability again. A later identity change cannot reset protection. Missing or
failed protection returns `undefined`. Only successful preparation returns
`address` and `accept`. The [Server](../../apps/server/src/service-protection.ts)
and [Computer](../../apps/computer/src/supervisor/service-protection.ts) applications
create the listeners. Any error binding the local socket rejects startup.

The abstract Linux socket `opencrane-private-${role}` accepts one lowercase UUID
followed by a newline. Each client has a 64-byte request limit and a two-second
inactivity timeout. The service closes a client with an invalid request or a
false readiness check. Otherwise it returns the challenge, a vertical bar,
the current result and a newline. The caller checks the identity of the peer.

The collector imports `runnerProtected` from `@opencrane/isolation-protection/runner`
and fixed failure codes from `@opencrane/isolation-protection/failure`.
Both images compile [runner-protection.c](protection/src/runner-protection.c)
next to the TypeScript loader as `runner-protection.node`. The probes link to
the same file. The [collector tests](../../scripts/private-memory-qualification/README.md)
include local socket tests and restricted Docker tests of the native helper.

## Container checks

The [Server adapter](../../apps/server/src/qualification/reader.ts) supplies
`deploymentReader` to the collector and the live result check. Each local inspection
uses the Docker socket at `/var/run/docker.sock` and allows 120 seconds and 64 KiB
of output. Isolation supplies the container, image and host schemas. It chooses
the command and the strict schema for the event stream response.
Server runs the [supervisor](../../apps/server/src/qualification/supervisor.mjs)
in the selected container. A failed probe or malformed response refuses the check.

The supervisor starts one process group under `/run/opencrane-memory-qualification.lock`.
It cancels on input closure, a 120-second deadline or more than 64 KiB of combined
output. The Docker client allows 130 seconds for the check and cleanup. Only a
successful result or a recognised host refusal may return after cleanup. If cleanup
fails, the supervisor keeps the lock to prevent a second check from overlapping.

Run the [container tests](../../scripts/private-memory-qualification/container-process.test.ts)
with the collector's Vitest configuration on a machine with local Docker access.

## Address checks

Import both checks from `@opencrane/isolation-network-addresses`.
Neither reads environment settings.
`remoteEndpoint(value)` returns a parsed HTTPS URL or throws `invalid_endpoint`.
It checks the address format without contacting DNS. The transport must check the
answers at connection time. `isPublicAddress({ address, family })` checks a single
resolver answer against the public IPv4 and IPv6 ranges.
The address rules retain the source credit in [address-policy.ts](network/addresses/src/address-policy.ts).

## Remote HTTPS requests

Import `prepareRemote` and `exchangeRemote` from `@opencrane/isolation-network-https`.
Import `RemoteNetwork` and `RemoteReply` from
`@opencrane/isolation-network-https/types`. Import `RemoteRefusal`
from `@opencrane/events-egress` and its type from `@opencrane/events-egress/types`. The reply mode defaults to JSON.
Use the revocation mode for a token withdrawal and the discovery mode to tell
a request that needs sign-in from one that was denied.
Pass the approved URL, network settings and cancellation
signal to `prepareRemote`. It checks every address and selects the first only
when all are public. Pass that result to `exchangeRemote`, then the
`RemotePost` with its encoded body and matching headers, network settings,
cancellation signal and `RemoteResponseChecks`. Set `maximumBytes` on every
request and choose `replyType` when the default JSON checks do not apply. The [client](network/https/src/remote-https.ts) sends one POST to the
checked address. TLS still checks the original hostname.

With `RemoteNetwork.sendDeadline`, withhold the body and headers until the
socket reports `secureConnect` and authorisation succeeds. Stop a stalled
connection at the earlier of the local performance clock limit and the
absolute UTC expiry in milliseconds. Check both clocks again before sending.
If supplied, `sendDeadline.signal` stops a cancelled call before opening the socket
or while waiting for TLS. Remove the cancellation listener before starting the
POST and when closing a failed socket. After the request finishes writing,
leave the reply to its original timeout. The [personal dispatch tests](../../tests/integration/models/mcp/test/mcp-personal-deadline.test.ts)
check cancelled connections, listener removal and a reply after the send limit.
[Gateway tests](../../apps/agent-gateway/test/credentials/bearer-identity.test.ts)
cover a stalled socket and both deadlines during certificate verification.

The caller chooses the endpoint, checks permission and sets the deadline.
Keep network overrides out of request data. Reject redirects, session headers,
non-200 responses and replies beyond the caller's limit. Require JSON except
for a revocation reply. Only discovery distinguishes 401 from 403.
The [discovery tests](../../apps/server/test/tools/catalogue/mcp-discovery.test.ts) and
[sign-in tests](../tools/accounts/oauth/provider/test/oauth-exchange.test.ts) exercise
the address, certificate, size and cancellation checks with local services.

## Egress socket checks

Use `@opencrane/isolation-network-egress/guard` for the connection and transport.
`connectEgressDestination(incoming, destination, transport)` checks host and port
with `egressDestinationSchema`, reads the TLS ClientHello, resolves every address
and checks all answers before connecting to the first checked IP.
The caller receives the paused incoming socket's buffered bytes, the checked IP
and the connected upstream socket. It must forward those bytes and own both sockets
afterwards. There is no fallback or connection pool. Each call resolves again.

Each read, DNS lookup and connection attempt has a one-second deadline. A ClientHello
must fit in one TLS record and at most 16 KiB of buffered input. TCP fragmentation
is supported. The guard refuses a ClientHello split across TLS records.
Exactly one visible SNI name must equal the approved, normalised hostname. Missing
or repeated names, duplicate extensions, malformed lengths and ECH are refused.
On failure the guard destroys both sockets if open. Errors use fixed reasons
and never include bytes, DNS replies or underlying messages.
The default `systemTransport` uses `lookup({ all: true })` and `net.connect` with a checked IP.
Tests inject an `EgressTransport` that maps that IP to a recording loopback server.

## Tests

Run from the repository root. The guard and relay tests use local sockets.
The gateway tests in [Models](../models/main/README.robot.md#egress-socket-checks)
also exercise the connection with the gateway and NATS running.

```sh
nice -n 10 npx vitest run tests/integration/models/egress/test/egress-guard.test.ts tests/integration/models/egress/test/egress-relay.test.ts
```

## Unavailable personal context

`LoadedMemoryRefused` carries the public message `memory_context_unavailable`
and an optional cause. Import the class from `@opencrane/isolation-workloads-readiness/refusal`
so checks of the saved context and the computer's key directory use the same constructor.
Keep the cause within the service.

Import `personalMemoryReadiness` from `@opencrane/isolation-workloads-readiness`.
It checks a supplied path or `MEMORY_KEY_DIRECTORY`.
It returns the device and inode as `directoryId` and a `confirm` function.
Confirm the same directory, owner and key files again before use. The check
never creates a key or changes permissions. The [Server fixture](../../apps/server/test/support/memory/delivery/personal-memory-keys.ts)
can replace the directory to test a change after admission.
