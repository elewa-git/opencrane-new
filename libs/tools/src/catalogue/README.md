# Tool catalogue

Check the descriptions from a remote tool server and prepare reviewed settings for the gateway.

## What it is responsible for

Match each discovery reply to its request and each publication job to its saved event.

## Main files

- [remote.ts](remote.ts) requests descriptions and tool lists.
- [gateway-configuration.ts](gateway-configuration.ts) handles saved publications.

## How it connects

The server requests the catalogue. A background worker starts the publication job.
Both use the [public entry point](../index.ts).

## How to run or test it

See the [catalogue and gateway tests](../../README.robot.md#remote-catalogue).
