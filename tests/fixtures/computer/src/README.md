# Computer fixture source

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Disposable Computer](../README.md) › Computer fixture source

**Testing an assistant's Computer**

Start the model stand-in → **Run the selected Computer image** → Open an authenticated connection

Several test suites need a working Computer, and each would otherwise have to build its own.
This code starts the chosen image, connects it to a local model stand-in and installs a test
credential when asked. The connection helpers keep the same local port available while a
test restarts the channel.

## What it is responsible for

Start a local model stub and relay, run the Computer with the selected
image and install a test credential when requested. The caller owns the
returned fixture and must call `close` after use.

## Main files

[Memory fixtures](memory/README.md) prepare the private tool catalogue for a test turn.

[Wire examples](examples/README.md) let both ends check the same requests and replies.

[Computer setup](upload-computer.ts) runs the test image. The
[bridge helpers](computer-bridge.ts) open an authenticated WebSocket and
provide a loopback port that can survive channel restarts. The
[fixture settings](upload-computer.types.ts) describe the image, credentials
and isolation choices. [Test credentials](computer-credentials.ts) use a
temporary issuer and the installer inside the running image.
[Container settings](computer-container.ts) select the default image and set the capabilities, volume and
environment for each run.

## How it connects

The calling test chooses the scenario, judges the result and closes the Computer afterwards.

Use the command from the [Computer image](../../../../apps/computer/Dockerfile)
and send model requests to the [development stub](../../../../infra/dev-stack/model-stub.ts).
The [calling tests](../README.md) own the scenarios and expected results.

## How to run or test it

With the local test image selected in `COMPUTER_TEST_IMAGE`, run

```sh
nice -n 10 npm test -- apps/server/test/conversations/bridge/reports/bridge-credentials.test.ts
```
