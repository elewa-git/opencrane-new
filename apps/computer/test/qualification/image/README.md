# Installed image checks

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer image checks](../README.md) › Installed image checks

**Checking a Computer image before use**

Build the image through a local registry → **Inspect its tools and licence notices** → Restart it and check the workspace

A newly built Computer should contain its expected tools, account for the licences of its
packaged software and keep a person's workspace through a restart. These checks examine the
installed image and then resume it on the local cluster. A failure could mean missing
notices, a command with the wrong permissions or work lost after a restart.

## What it is responsible for

Keep the temporary registry available during the build. Verify the image with the
installed software and check the resumed workspace on the local cluster.

## Main files

- [registry-forwarder.mjs](registry-forwarder.mjs) forwards the temporary local registry
  connection used during qualification.
- [notice-completeness.py](notice-completeness.py) checks that the collected licence notices
  account for the packaged dependencies.
- [pvc.mjs](pvc.mjs) restarts the Computer on its storage volume and checks that the workspace
  survives.
- [exec-host.mjs](exec-host.mjs) reads a document through a command in the installed Computer.
- [private-capabilities.mjs](private-capabilities.mjs) checks the declared Linux capabilities and
  the commands permitted inside a turn.

## How it connects

The build script runs the local checks, and the image runner tests the storage volume in its
temporary namespace.

The [build script](../../../build.sh) invokes the local checks. The [image runner](../../run.mjs)
checks the persistent volume in its temporary namespace.

## How to run or test it

Check the local registry connection without starting a cluster. Run
`nice -n 10 npx vitest run apps/computer/test/gateway/registry-forwarder.test.ts`.
