# Installed image checks

Check the installed tools, licence notices and workspace after a restart.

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

The [build script](../../../build.sh) invokes the local checks. The [image runner](../../run.mjs)
checks the persistent volume in its temporary namespace.

## How to run or test it

Check the local registry connection without starting a cluster. Run
`nice -n 10 npx vitest run apps/computer/test/gateway/registry-forwarder.test.ts`.
