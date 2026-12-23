# File submission

Check the contents of an upload and confirm the scanner's answer before storage.

## What it is responsible for

Identify supported formats and refuse unsafe files with a fixed reason.

## Main files

- [types.ts](types.ts) starts the [inspection worker](types-worker.ts) with time and memory limits.
- [inspection-refusal.ts](inspection-refusal.ts) checks the reason copied from the worker.
- [scanner.ts](scanner.ts) sends the bytes and checks the reply.
- [refusals.ts](refusals.ts) defines errors for file requests and unavailable services.

## How it connects

The server calls the [public operations](../index.ts) after checking access.
The [scanner service](../../../../infra/clamav/README.md) runs separately.

## How to run or test it

Run the [inspection and scanner tests](../../README.md#how-to-run-or-test-it).
