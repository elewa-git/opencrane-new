# Disposable Computer

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Disposable Computer

**Testing an assistant's Computer**

Start an isolated Computer → **Restart it with the same home** → Check which files survive

An assistant's files should still be there after its Computer restarts. This fixture runs a
throwaway Computer in Docker with its own home storage, a test credential and a local
stand-in for the model. A failed restart check could mean that saved work or the connection
to the Computer would be lost.

## What it is responsible for

Start an isolated Computer, expose its bridge on a loopback port and
let tests restart it with the same home directory. Each caller closes
its fixture after the test.

## Main files

The [Pod template](pod-template.ts) selects the checked-in Computer digest
for bridge replacement and wake timing on k3d. Docker and the Pod use
different addresses for the same registry. Each test gets its own copy of the
[template](../../../apps/computer/sandbox-template.json).

The [Computer fixture](src/upload-computer.ts) starts the container and
opens an authenticated bridge. See the [source guide](src/README.md)
for the settings and cleanup responsibilities.

The [substitute kubectl](fake-kubectl.ts) records command arguments and input without
contacting a cluster. Call `close` after each test to restore the search path.

## How it connects

Server tests deliver files to it, Computer tests restart it, and private Memory checks use
the same container with the local model stand-in.

[Server upload tests](../../../apps/server/test/files/delivery/upload.test.ts) deliver a file.
[Computer restart tests](../../../apps/computer/test/supervision/supervisor-restart.test.ts)
check what survives. The [private Memory checks](../../../scripts/private-memory-qualification/bridge-container.test.ts)
use the same container and the local model stub.

## How to run or test it

Run from the repository root with Docker available and
`COMPUTER_TEST_IMAGE` set to the local test image.

```sh
nice -n 10 npm test -- apps/server/test/conversations/bridge/reports/bridge-credentials.test.ts
```
