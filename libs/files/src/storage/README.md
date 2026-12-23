# File storage

Connect to the file store with short-lived credentials.

## What it is responsible for

Keep request limits separate and read the latest credentials before each request.

## Main files

[storage.ts](storage.ts) builds the MinIO client and bounds the responses it reads into memory.

## How it connects

The server and the installation tools share the client through [the Files entry point](../index.ts).

## How to run or test it

Run the [storage tests](../../README.robot.md#storage).
