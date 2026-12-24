# Private turn checks

Run an isolated conversation on the local test cluster.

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

The [build script](../../../build.sh) starts this check after the image is available.
The runner sends files to the Pod under `/fixture` and invokes the [fault checks](../faults/README.md).

## How to run or test it

Check the final result without a cluster by running
`nice -n 10 npx vitest run apps/computer/test/isolation/private-result.test.ts`.
