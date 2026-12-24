# Computer fixture source

Let tests that use the Computer bridge run without importing another app's test code.

## What it is responsible for

Start a local model stub and relay, run the Computer with the selected
image and install a test credential when requested. The caller owns the
returned fixture and must call `close` after use.

## Main files

[upload-computer.ts](upload-computer.ts) supplies the Computer and the
WebSocket connection used by the calling tests. The
[fixture settings](upload-computer.types.ts) describe the image, credentials
and isolation choices.

## How it connects

Use the command from the [Computer image](../../../../apps/computer/Dockerfile)
and send model requests to the [development stub](../../../../infra/dev-stack/model-stub.ts).
The [calling tests](../README.md) own the scenarios and expected results.

## How to run or test it

With the local test image selected in `COMPUTER_TEST_IMAGE`, run

```sh
nice -n 10 npm test -- apps/server/test/bridge-credentials.test.ts
```
