# Isolated provider installations

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Model settings and personal plan fixtures](../README.md) › Isolated provider installations

**Connecting a model provider**

Save a provider key as an administrator → **Prepare the provider settings the test needs** → Send a request and compare its recorded cost

Before relying on a model provider, an organisation needs to know that its key, permissions
and costs are handled correctly. This setup runs a local stand-in for the provider alongside
a real gateway. A failure could mean that the wrong key was used, a member gained an owner's
rights or the recorded cost did not match the requests sent.

## What it is responsible for

Start services, give an owner and a member different permissions and issue
sessions for their requests. Keep credentials and Gateway output in the test
directory. After each test, close the services and remove that directory.

## Main files

- [Installation](installation.ts) starts Server, OpenFGA, the budget writer,
  Agent Gateway and the local provider. It can also reopen Server from events.
- [Requests](requests.ts) signs requests and creates a separate test connection
  when a check needs to keep the primary connection available.
- [Primary connection](primary.ts) saves a key and prepares the requested
  revision through the same routes that an administrator uses.
- [Local provider](upstream.ts) returns controlled model replies and records
  call counts and a digest of the authorisation header.
- [Examples](examples.ts) keep expected requests and replies independent
  of changes to the implementation.

## How it connects

Verification tests compare the requests that reach the provider with the recorded cost.
Change tests check how keys are kept and how the Server switches to managed calls.

The [verification tests](../../../models/providers/verification/README.md) compare
the requests that reach the provider with the recorded cost. The
[change tests](../../../models/providers/changes/README.md) exercise key custody
and the switch to managed calls. Both use NATS events and PostgreSQL projections.

## How to run or test it

Use the [Server test services](../../../README.md) and the local Agent Gateway
binary installed by the [tool setup script](../../../../../../spikes/s0-1c-real-model-smoke/scripts/fetch-tools.sh).
Run from the repository root. Each test prepares its own connection and can
also be selected by name.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers/verification
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/providers/changes
```
