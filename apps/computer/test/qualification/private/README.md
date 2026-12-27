# Private turn checks

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer image checks](../README.md) › Private turn checks

**Checking that private work leaves nothing behind**

Give a test session its grant → **Run one isolated conversation** → Inspect remaining data and access

A private conversation should lose its access and have its private data removed when the
turn ends. This check runs one on the local test cluster, using local responses so that no
messages go to a model provider. A failure could mean that private data remained, access
stayed open or the evidence was incomplete.

## What it is responsible for

Keep the signing key on the host, drive the private session and check that the Computer
removes private data and closes access after the turn.

## Main files

- [private-turns.mjs](private-turns.mjs) runs a private turn in a temporary namespace and checks
  what remains afterwards.
- [private-driver.mjs](private-driver.mjs) drives the installed Codex client with a grant supplied
  by the test host.
- [private-provider.mjs](private-provider.mjs) serves responses locally so the test does not send
  messages to a model provider.
- [private-result.mjs](private-result.mjs) combines the observations and rejects incomplete
  checks.

## How it connects

The build script starts this check once the image is available, and the runner combines its
observations with the separate crash checks.

The [build script](../../../build.sh) starts this check after the image is available.
The runner sends files to the Pod under `/fixture` and invokes the [fault checks](../faults/README.md).

### Business logic

- The signing key stays on the test host throughout the run.
- Incomplete observations are rejected.

## How to run or test it

Check the final result without a cluster by running
`nice -n 10 npx vitest run apps/computer/test/isolation/private-result.test.ts`.
