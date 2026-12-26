# Disposable Computer

Run a Computer in Docker with its own home volume, a local model stub
and test credentials. The same setup serves Server, Computer and private
Memory checks.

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
