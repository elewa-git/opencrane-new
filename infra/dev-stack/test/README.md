# Development journey helpers

[OpenCrane](../../../README.md) › [Infrastructure](../../README.md) › [Development stack](../README.md) › Development journey helpers

**Testing OpenCrane journeys**

Prepare controlled replies → **Run the journey** → Check what the user sees

Some problems are hard to repeat on demand, such as an update that stops halfway. These
helpers give development tests controlled replies, temporary certificates and planned
failures. They also record the actions a journey takes.

## What it is responsible for

Provide controlled responses for setup, sign-in and package updates. Simulate a
rollback that inherits private custody settings without using a cluster.
Keep the checks for what the user sees in the tests next to each journey.

## Main files

- [Personal key checks](key-check.ts) give Server and Gateway tests separate
  certificates and an encrypted loopback connection on a fresh port.
  [Server integration tests](verify-personal.ts) use Approver and a local MCP.
  [Approval exchange tests](approval-exchange.ts) use a separate client identity,
  an independently authenticated listener and an HTTPS identity tool.
  They also supply Gateway's packaged settings so the launcher can select its
  client role without gaining access to the listener key. The process tests
  [resolve the exact Service name](service-name.ts) on loopback and still verify the certificate.

- [Website permissions](website-permission.ts) connect the Gateway and Approver
  checks for the Admin API tests. They run the apps' own
  [private HTTPS listeners](../../../libs/computers/website-permissions/README.md)
  with a separate disposable authority for each connection. The [test resolver](service-name.ts)
  sends the two exact Service names to loopback while preserving the TLS host check.
  Each participant loads an independent [test mount](website-role-volume.ts). Remove its four files
  before opening either listener.
- [Budget commands](budget-command.ts) provide a temporary signer and distinct
  private certificates for a real Gateway and a single leased writer.
  They can also start the [installed command routes](../private-gateway.ts)
  against that writer to compare the two paths.
  The standalone process receives public verification keys. The test
  Gateway calls it without constructing a second writer. The [test resolver](service-name.ts)
  also lets the client check an installation's DNS identity over real TLS.
- [Usage reports](usage.ts) connect the real Gateway reader and client
  to a disposable Budget listener with an independent certificate. The
  reader keeps its own log and file position.
- [Private forwarding](budget-forwarding.mjs) tests the TCP relay on two loopback
  addresses. It checks Budget forwarding, the Compose command route and the
  isolation of Approver and packaged Gateway commands without starting a stack.

- [Hosted tools](mcp-hosted-fixture.ts) run the [Ops cluster tests](../../../apps/ops/test/tools/cluster/README.md)
  with simulated Kubernetes replies to check cleanup when a namespace or policy has changed.
- [`demo-recording.ts`](demo-recording.ts) starts a local service that records demo requests.
- [`rehearsal-page.ts`](rehearsal-page.ts) supplies the page used in browser rehearsal tests.
- [`personal-oauth-journey.ts`](personal-oauth-journey.ts) exercises the personal account connection.
- [The update fixture](package-update-fixture.ts) validates saved settings, volume mounts
  and operator actions. [Its types](package-update-fixture.types.ts) describe the simulated
  installation and the storage each Computer should keep after an update or rollback.
  Test renewal of both TLS pairs and recovery after an interrupted change.

## How it connects

Tests beside each journey use these helpers for sign-in, personal account connections,
private service links and package updates. A failure can mean that a journey took the wrong
action, a private connection accepted the wrong service or a rollback lost saved settings.
Controlled replies cover only the path under test, so a live account still needs its own
check.

The [rehearsal tests](../demo-rehearsal.test.ts) drive the simulated page. The [sample
document](../fixtures/README.md) stays with the file journey. A recorded response only checks the
path under test. A live account still requires a separate check.

See the [dev-stack guide](../README.md) for the wider context.

[installation.ts](installation.ts) connects Server integration tests to the gateway
installer, supplies the local [Approver](../private-gateway.ts) check for every
page and refuses DNS lookups without a test resolver.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 node --experimental-strip-types --test infra/dev-stack/demo-rehearsal.test.ts
```
