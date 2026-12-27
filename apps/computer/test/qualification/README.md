# Computer image checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Computer image checks

**Checking a Computer image before use**

Build the Computer image → **Exercise it with a temporary identity** → Review access and clean-up results

A Computer image can build successfully and still fail once its installed parts work
together. These checks run it on a local test cluster with a temporary identity, then try
real connections, commands and private sessions. A failure could mean that a closed thread
kept its access, a permission reached the wrong place or an installed tool did not work.

## What it is responsible for

Issue a signed pass and its public verifier. Keep the private signing key on the
test host and discard it before starting a connection. Verify the grant for
each thread and check that a closed thread loses access. Run private compaction
in a separate child with its own short-lived permission.

## Main files

- [Cluster selection](cluster/README.md) keeps both checks on the requested local node.
- [credential.ts](credential.ts) uses the same issuer as the workers.
- [credential.test.ts](credential.test.ts) checks the signed generation against the Pod identity.
- [isolation.mjs](isolation.mjs) sends grants through the running bridge.
- [compaction.mjs](compaction.mjs) gives a private child its own proxy and temporary home.
- [Desktop and document checks](desktop/README.md) test the desktop, terminal and installed
  document tools.
- [Installed image checks](image/README.md) check the installed tools, licence notices and
  workspace after a restart.
- [Codex protocol checks](codex/README.md) capture how the installed client loads tools and asks
  for permission.
- [Tool discovery in private sessions](discovery/README.md) checks what a fresh Codex thread can
  see before the first private request.
- [Private Memory calls](memory/README.md) check actual Codex requests for a recall or a change to
  Memory.
- [Private process failures](faults/README.md) inspect files left after a test process stops
  unexpectedly.
- [Private turn checks](private/README.md) run an isolated conversation on the local test cluster.

## How it connects

The image runner pairs a real gateway with a test provider that asks the Computer to run a
command, then checks the user's permissions inside that command.

[Auth](../../../../libs/auth/main/README.md) issues the pass. The
[private turn check](private/private-turns.mjs) sends it to the installed bridge.
The [image runner](../run.mjs) starts a real Agent Gateway and a test provider in
a temporary namespace. The provider asks the Computer to run a command. The test
then checks the user's permissions inside that command.

## How to run or test it

Run this check from the repository root without a running cluster.

```sh
nice -n 10 npx vitest run apps/computer/test/qualification
```

For the full checks, follow the [image build instructions](../../README.robot.md#build-and-check).
The local cluster must have gVisor and the pinned fixture image.
